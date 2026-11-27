import { NextRequest, NextResponse } from "next/server";
import { getNgnUsdRate, ngnToUsdc } from "@/lib/rate";
import { generatePaymentReference } from "@/lib/solana";
import { readStore, writeStore } from "@/lib/store";
import type { PaymentRequest, StablecoinAsset } from "@/lib/types";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      fromHandle?: string;
      amountNgn?: number;
      asset?: StablecoinAsset;
      note?: string;
    };

    const amountNgn = Number(body.amountNgn);
    if (!Number.isFinite(amountNgn) || amountNgn < 100 || amountNgn > 5_000_000) {
      return NextResponse.json(
        { error: "Request amount must be between ₦100 and ₦5,000,000." },
        { status: 400 }
      );
    }

    const rate = await getNgnUsdRate();
    const asset: StablecoinAsset = body.asset === "USDG" ? "USDG" : "USDC";
    const reference = await generatePaymentReference();
    const store = readStore();

    const item: PaymentRequest = {
      id: `req_${Date.now().toString(36)}`,
      fromHandle: body.fromHandle?.trim() || "tunde@gbam.sol",
      amountNgn,
      amountUsdc: ngnToUsdc(amountNgn, rate.midRateNgn),
      asset,
      note: body.note?.trim().slice(0, 80) || "Payment request via @gbam.sol",
      reference,
      status: "pending",
      createdAt: new Date().toISOString(),
    };

    store.paymentRequests.unshift(item);
    writeStore(store);
    return NextResponse.json({ request: item, paymentRequests: store.paymentRequests }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Unable to create payment request." }, { status: 400 });
  }
}
