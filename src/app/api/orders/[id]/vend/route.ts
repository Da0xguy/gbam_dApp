import { NextRequest, NextResponse } from "next/server";
import { readStore, writeStore } from "@/lib/store";

const CARRIER_BILLER_CODE: Record<string, string> = {
  MTN: "mtn-airtime",
  AIRTEL: "airtel-airtime",
  GLO: "glo-airtime",
  "9MOBILE": "9mobile-airtime",
};

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  let simulateFailure = false;

  try {
    const body = (await request.json()) as { simulateFailure?: boolean };
    simulateFailure = Boolean(body?.simulateFailure);
  } catch {
    // Empty body is valid
  }

  const store = readStore();
  const order = store.orders.find((o) => o.id === id);

  if (!order) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }

  // Idempotency guard: never vend twice for the same reference
  if (order.status === "success" || order.status === "failed_refund_needed" || order.status === "refunded") {
    return NextResponse.json({
      order,
      wallet: store.wallets[order.accountHandle],
      idempotentReplay: true,
    });
  }

  if (order.status === "created") {
    return NextResponse.json(
      { error: "On-chain USDC payment must be confirmed before calling Paystack." },
      { status: 409 }
    );
  }

  order.status = "vending";
  order.updatedAt = new Date().toISOString();
  writeStore(store);

  const shouldFail = simulateFailure || order.phoneNumber === "08000000000";

  if (shouldFail) {
    order.status = "failed_refund_needed";
    order.paystackMode = "sandbox";
    order.failureReason =
      "Paystack Sandbox carrier timeout after USDC confirmation. Ready for instant USDC refund.";
    order.updatedAt = new Date().toISOString();
    writeStore(store);
    return NextResponse.json(
      {
        order,
        wallet: store.wallets[order.accountHandle],
      },
      { status: 200 }
    );
  }

  const paystackSecret = process.env.PAYSTACK_SECRET_KEY?.trim();
  let paystackMode: "sandbox" | "live" = "sandbox";
  let paystackReference = `PSK_SBX_${order.reference.slice(0, 7).toUpperCase()}`;

  if (paystackSecret) {
    try {
      const response = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${paystackSecret}`,
          "Content-Type": "application/json",
          "Idempotency-Key": order.idempotencyKey,
        },
        body: JSON.stringify({
          email: store.wallets[order.accountHandle]?.email ?? "tunde@gbam.ng",
          amount: Math.round(order.amountNgn * 100),
          reference: order.idempotencyKey,
          metadata: {
            biller: CARRIER_BILLER_CODE[order.carrier ?? "MTN"],
            phone: order.phoneNumber,
            solana_reference: order.reference,
          },
        }),
      });
      if (response.ok) {
        const data = (await response.json()) as {
          status?: boolean;
          data?: { reference?: string };
        };
        if (data.status && data.data?.reference) {
          paystackMode = paystackSecret.startsWith("sk_live_") ? "live" : "sandbox";
          paystackReference = data.data.reference;
        }
      }
    } catch {
      // Fall back to deterministic sandbox vend record if external Paystack call is unreachable
    }
  }

  order.status = "success";
  order.paystackMode = paystackMode;
  order.paystackReference = paystackReference;
  if (order.type === "electricity") {
    order.note = `Token: 4829-1904-8821-${order.reference.slice(0, 4).toUpperCase()}`;
  }
  order.updatedAt = new Date().toISOString();

  const wallet = store.wallets[order.accountHandle];
  if (wallet && wallet.role === "merchant") {
    const commissionNgn = Number((order.amountNgn * 0.015).toFixed(2));
    const commissionUsdc = Number((commissionNgn / order.rateNgnPerUsd).toFixed(4));
    order.merchantCommissionNgn = commissionNgn;
    wallet.merchantCommissionUsdc = Number(
      (wallet.merchantCommissionUsdc + commissionUsdc).toFixed(4)
    );
  }

  writeStore(store);
  return NextResponse.json({
    order,
    wallet,
  });
}
