import { NextRequest, NextResponse } from "next/server";
import { getNgnUsdRate, ngnToAsset } from "@/lib/rate";
import { generatePaymentReference } from "@/lib/solana";
import { readStore, writeStore } from "@/lib/store";
import type { PaymentRequest, StablecoinAsset } from "@/lib/types";
import { getAuthenticatedAccount } from "@/lib/privy-server";

export async function POST(request: NextRequest) {
  try {
    const account = await getAuthenticatedAccount(request);
    if (!account) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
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
    if (!rate.isLiveSource || !rate.cryptoUpdatedAt || rate.midRateNgn <= 0) {
      return NextResponse.json({ error: "Live FX and stablecoin market pricing are unavailable. Try again shortly." }, { status: 503 });
    }
    const asset: StablecoinAsset = body.asset === "USDG" ? "USDG" : "USDC";
    const reference = await generatePaymentReference();
    const store = readStore();

    const item: PaymentRequest = {
      id: `req_${Date.now().toString(36)}`,
      ownerHandle: account.handle,
      fromHandle: account.handle,
      amountNgn,
      amountUsdc: ngnToAsset(amountNgn, rate, asset),
      asset,
      note: body.note?.trim().slice(0, 80) || "Payment request via @gbam.sol",
      reference,
      status: "pending",
      createdAt: new Date().toISOString(),
    };

    store.paymentRequests.unshift(item);
    writeStore(store);
    return NextResponse.json({ request: item, paymentRequests: store.paymentRequests.filter((entry) => entry.ownerHandle === account.handle) }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Unable to create payment request." }, { status: 400 });
  }
}
