import { NextRequest, NextResponse } from "next/server";
import { getNgnUsdRate, ngnToAsset } from "@/lib/rate";
import {
  buildSolanaPayUrl,
  GBAM_TREASURY_ADDRESS,
  generatePaymentReference,
} from "@/lib/solana";
import { normalizeGbamHandle, resolveGbamHandleOrSns } from "@/lib/gbam-handles";
import type { StablecoinAsset } from "@/lib/types";
import { getAuthenticatedAccount } from "@/lib/privy-server";

export async function POST(request: NextRequest) {
  try {
    const account = await getAuthenticatedAccount(request);
    if (!account) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    const body = (await request.json()) as {
      amountNgn?: number;
      type?: "airtime" | "send" | "crosschain" | "cashout";
      asset?: StablecoinAsset;
      recipient?: string;
      memo?: string;
    };

    const amountNgn = Number(body.amountNgn);
    if (!Number.isFinite(amountNgn) || amountNgn < 50 || amountNgn > 5_000_000) {
      return NextResponse.json(
        { error: "Enter an amount between ₦50 and ₦5,000,000." },
        { status: 400 }
      );
    }

    const type = body.type ?? "airtime";
    const asset: StablecoinAsset = body.asset === "USDG" ? "USDG" : "USDC";
    const rate = await getNgnUsdRate();
    if (!rate.isLiveSource || !rate.cryptoUpdatedAt || rate.midRateNgn <= 0) {
      return NextResponse.json({ error: "Live FX and stablecoin market pricing are unavailable. Try again shortly." }, { status: 503 });
    }
    const amountUsdc = ngnToAsset(amountNgn, rate, asset, true);
    const reference = await generatePaymentReference();

    let recipientAddress = GBAM_TREASURY_ADDRESS;
    let recipientLabel = "gbam.sol";
    if (type === "send" && body.recipient) {
      const resolved = await resolveGbamHandleOrSns(body.recipient);
      if (!resolved) {
        return NextResponse.json(
          { error: normalizeGbamHandle(body.recipient)
            ? `No gbam! wallet is linked to ${normalizeGbamHandle(body.recipient)} yet. Ask them to finish setup or use their Solana address.`
            : "Recipient handle or Solana address could not be resolved." },
          { status: 404 }
        );
      }
      recipientAddress = resolved.address;
      recipientLabel = resolved.domain;
    }

    const solanaPayUrl = buildSolanaPayUrl({
      recipient: recipientAddress,
      amount: amountUsdc,
      asset,
      reference,
      label: "gbam!",
      message:
        type === "airtime"
          ? `Airtime ₦${amountNgn.toLocaleString("en-NG")}`
          : `Transfer to ${recipientLabel}`,
      memo: body.memo?.slice(0, 64),
    });

    return NextResponse.json({
      quoteId: `qt_${reference.slice(0, 10)}`,
      amountNgn,
      amountUsdc,
      asset,
      rate,
      feeSponsoredBy: "Kora Relayer",
      networkFeeUsdc: 0,
      reference,
      recipientAddress,
      recipientLabel,
      solanaPayUrl,
      expiresAt: new Date(Date.now() + 90_000).toISOString(),
    });
  } catch {
    return NextResponse.json({ error: "Invalid quote request." }, { status: 400 });
  }
}
