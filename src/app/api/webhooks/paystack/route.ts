import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getPaystackSecret, paystackRequest, type PaystackMode } from "@/lib/paystack";
import { readStore, writeStore } from "@/lib/store";
import { settlePaystackOnramp } from "@/lib/paystack-settlement";

export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("paystack-signature") ?? "";
  const legacySignature = request.headers.get("x-paystack-signature") ?? "";
  let event: { event?: string; data?: { reference?: string; status?: string; amount?: number; currency?: string } };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid webhook body." }, { status: 400 });
  }
  if (!(["charge.success", "bank.transfer.rejected"] as string[]).includes(event.event ?? "") || !event.data?.reference) return NextResponse.json({ received: true });

  const store = readStore();
  const order = store.orders.find((item) => item.paystackReference === event.data?.reference);
  if (!order) return NextResponse.json({ received: true });
  const mode: PaystackMode = order.paystackMode === "live" ? "live" : "test";
  try {
    const modernSecret = process.env[`PAYSTACK_WEBHOOK_SECRET_${mode}`]?.trim();
    let valid = false;
    if (modernSecret && signature) {
      const parts = signature.split(",").map((part) => part.trim().split("=", 2) as [string, string]);
      const timestamp = parts.find(([key]) => key === "t")?.[1];
      const signedEntries = parts.filter(([key]) => key === "v1").map(([, value]) => value);
      const timestampNumber = Number(timestamp);
      if (/^\d+$/.test(timestamp ?? "") && Math.abs(Date.now() / 1000 - timestampNumber) <= 300) {
        const expected = createHmac("sha512", modernSecret).update(`${timestamp}.`).update(rawBody).digest();
        valid = signedEntries.some((entry) => {
          const value = entry.slice(entry.indexOf(":") + 1);
          if (!/^[0-9a-f]{128}$/.test(value)) return false;
          const supplied = Buffer.from(value, "hex");
          return supplied.length === expected.length && timingSafeEqual(supplied, expected);
        });
      }
    }
    if (!valid && legacySignature) {
      const expected = createHmac("sha512", getPaystackSecret(mode)).update(rawBody).digest();
      const supplied = /^[0-9a-f]{128}$/i.test(legacySignature) ? Buffer.from(legacySignature, "hex") : Buffer.alloc(0);
      valid = supplied.length === expected.length && timingSafeEqual(supplied, expected);
    }
    if (!valid) {
      return NextResponse.json({ error: "Invalid Paystack signature." }, { status: 401 });
    }
  } catch {
    return NextResponse.json({ error: "Paystack webhook credentials are unavailable." }, { status: 503 });
  }

  if (event.event === "charge.success" && order.status === "created") {
    let verified: { data: { status: string; reference: string; amount: number; requested_amount?: number; fees?: number | null; currency: string } };
    try {
      verified = await paystackRequest(`/charge/${encodeURIComponent(order.paystackReference!)}`, undefined, mode);
    } catch {
      return NextResponse.json({ error: "Could not verify the Paystack charge yet." }, { status: 502 });
    }
    const requestedAmount = verified.data.requested_amount ?? verified.data.amount;
    if (
      verified.data.reference !== order.paystackReference ||
      verified.data.status !== "success" ||
      verified.data.currency !== "NGN" ||
      requestedAmount !== order.amountNgn * 100
    ) return NextResponse.json({ received: true });

    order.paystackTotalNgn = verified.data.amount / 100;
    order.paystackFeeNgn = typeof verified.data.fees === "number"
      ? verified.data.fees / 100
      : Math.max(0, verified.data.amount - requestedAmount) / 100;
    order.status = "paid";
    order.updatedAt = new Date().toISOString();
    order.note = "NGN payment confirmed by Paystack. Treasury settlement is starting.";
    writeStore(store);
  }
  if (event.event === "charge.success" && order.status === "paid") {
    await settlePaystackOnramp(store, order);
  } else if (event.event === "bank.transfer.rejected" && order.status === "created") {
    order.status = "failed";
    order.failureReason = "Paystack rejected the bank transfer.";
    order.updatedAt = new Date().toISOString();
    writeStore(store);
  }
  return NextResponse.json({ received: true });
}
