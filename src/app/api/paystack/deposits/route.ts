import { NextResponse } from "next/server";
import { getNgnUsdRate, quoteOnramp } from "@/lib/rate";
import { getAuthenticatedAccount } from "@/lib/privy-server";
import { readStore, writeStore } from "@/lib/store";
import { getPaystackConfig, paystackRequest } from "@/lib/paystack";
import { getTokenProgramForAsset } from "@/lib/solana";
import { PAYSTACK_MAX_DEPOSIT_NGN, PAYSTACK_MIN_DEPOSIT_NGN } from "@/lib/paystack-limits";
import { assertTreasuryCanRelease } from "@/lib/treasury-program";
import { settlePaystackOnramp } from "@/lib/paystack-settlement";
import { withLiveBalances } from "@/lib/solana-balance";
import type { OrderRecord, StablecoinAsset } from "@/lib/types";

type ChargeResponse = {
  data: {
    reference: string;
    status: string;
    amount?: number;
    requested_amount?: number;
    fees?: number | null;
    display_text?: string;
    bank?: { name?: string } | string;
    account_number?: string;
    account_name?: string;
    account_expires_at?: string;
  };
};

export async function POST(request: Request) {
  const account = await getAuthenticatedAccount(request);
  if (!account) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const store = readStore();
  const wallet = store.wallets[account.handle];
  if (!wallet) return NextResponse.json({ error: "Wallet account not found." }, { status: 404 });

  try {
    const body = (await request.json()) as { amountNgn?: number; asset?: StablecoinAsset };
    const amountNgn = Math.round(Number(body.amountNgn));
    const asset: StablecoinAsset = body.asset === "USDG" ? "USDG" : "USDC";
    if (!Number.isFinite(amountNgn) || amountNgn < PAYSTACK_MIN_DEPOSIT_NGN || amountNgn > PAYSTACK_MAX_DEPOSIT_NGN) {
      return NextResponse.json({ error: "Paystack deposits must be between ₦1,000 and ₦100,000." }, { status: 400 });
    }
    const email = wallet.email?.trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: "Add a valid email to your account before starting a Paystack transfer." }, { status: 400 });
    }
    const rate = await getNgnUsdRate();
    if (!rate.isLiveSource || !rate.cryptoUpdatedAt) {
      return NextResponse.json({ error: "Live FX and stablecoin pricing are unavailable. Try again shortly." }, { status: 503 });
    }
    const quote = quoteOnramp(amountNgn, rate, asset);
    try {
      await assertTreasuryCanRelease(asset, quote.treasuryAmountUsdc);
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Treasury is not ready to accept deposits." }, { status: 503 });
    }
    const { mode } = getPaystackConfig();
    const reference = `gbam_${mode}_${crypto.randomUUID().replaceAll("-", "")}`;
    const response = await paystackRequest<ChargeResponse>("/charge", {
      method: "POST",
      body: JSON.stringify({
        email,
        amount: String(amountNgn * 100),
        currency: "NGN",
        reference,
        bank_transfer: { account_expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString() },
        metadata: { gbam_handle: wallet.handle, gbam_asset: asset },
      }),
    });
    const charge = response.data;
    const requestedChargeKobo = charge.requested_amount ?? amountNgn * 100;
    const paystackFeeNgn = typeof charge.fees === "number"
      ? charge.fees / 100
      : typeof charge.amount === "number"
        ? Math.max(0, charge.amount - requestedChargeKobo) / 100
        : undefined;
    const now = new Date().toISOString();
    const order: OrderRecord = {
      id: `ord_${Date.now().toString(36)}`,
      type: "onramp",
      status: "created",
      accountHandle: wallet.handle,
      counterparty: "Paystack bank transfer",
      asset,
      tokenProgram: getTokenProgramForAsset(asset),
      amountNgn,
      amountUsdc: quote.amountUsdc,
      spreadUsdc: quote.spreadUsdc,
      midRateNgn: rate.midRateNgn,
      rateNgnPerUsd: quote.rateNgnPerUsd,
      bufferPct: rate.bufferPct,
      rateSource: `${rate.source} · Locked at deposit creation`,
      feeSponsored: false,
      relayer: "Gbam Devnet Treasury",
      routeLabel: "Paystack bank transfer",
      reference,
      idempotencyKey: `gbam_paystack_${reference}`,
      paystackReference: charge.reference,
      paystackMode: mode,
      paystackFeeNgn,
      paystackTotalNgn: typeof charge.amount === "number" ? charge.amount / 100 : requestedChargeKobo / 100,
      note: "Awaiting Paystack transfer. Stablecoins are released after payment confirmation and treasury settlement.",
      createdAt: now,
      updatedAt: now,
    };
    store.orders.unshift(order);
    writeStore(store);
    return NextResponse.json({
      order,
      payment: {
        reference: charge.reference,
        status: charge.status,
        displayText: charge.display_text,
        bank: typeof charge.bank === "string" ? charge.bank : charge.bank?.name,
        accountNumber: charge.account_number,
        accountName: charge.account_name,
        expiresAt: charge.account_expires_at,
      },
      mode,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to start Paystack payment.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

export async function GET(request: Request) {
  const account = await getAuthenticatedAccount(request);
  if (!account) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const url = new URL(request.url);
  const reference = url.searchParams.get("reference");
  if (!reference) return NextResponse.json({ error: "Payment reference is required." }, { status: 400 });
  const retrySettlement = url.searchParams.get("retry") === "1";
  const store = readStore();
  const order = store.orders.find((item) => item.paystackReference === reference && item.accountHandle === account.handle);
  if (!order) return NextResponse.json({ error: "Payment not found." }, { status: 404 });
  let providerStatus: string = order.status;
  if (order.status === "created") {
    try {
      const verified = await paystackRequest<{ data: { status: string; reference: string; amount: number; requested_amount?: number; fees?: number | null; currency: string } }>(`/charge/${encodeURIComponent(reference)}`, undefined, order.paystackMode === "live" ? "live" : "test");
      const requestedAmount = verified.data.requested_amount ?? verified.data.amount;
      if (verified.data.reference !== reference || verified.data.currency !== "NGN" || requestedAmount !== order.amountNgn * 100) {
        return NextResponse.json({ error: "Paystack payment details do not match this order." }, { status: 409 });
      }
      const paystackTotalNgn = verified.data.amount / 100;
      const paystackFeeNgn = typeof verified.data.fees === "number"
        ? verified.data.fees / 100
        : Math.max(0, verified.data.amount - requestedAmount) / 100;
      const accountingChanged = order.paystackTotalNgn !== paystackTotalNgn || order.paystackFeeNgn !== paystackFeeNgn;
      order.paystackTotalNgn = paystackTotalNgn;
      order.paystackFeeNgn = paystackFeeNgn;
      if (accountingChanged) writeStore(store);
      providerStatus = verified.data.status;
      if (verified.data.status === "success") {
        order.status = "paid";
        order.updatedAt = new Date().toISOString();
        order.note = "NGN payment confirmed by Paystack. Treasury settlement is starting.";
        writeStore(store);
      } else if (["failed", "abandoned"].includes(verified.data.status)) {
        order.status = "failed";
        order.failureReason = `Paystack payment ${verified.data.status}.`;
        order.updatedAt = new Date().toISOString();
        writeStore(store);
      }
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to verify Paystack payment." }, { status: 502 });
    }
  }
  if (order.status === "paid") {
    const programLayoutMismatch = /InvalidProgramId|custom program error:\s*0xbc0\b|Error Number:\s*3008/i.test(order.failureReason ?? "");
    if (programLayoutMismatch && !retrySettlement) {
      return NextResponse.json({
        status: "treasury_pending",
        order: {
          ...order,
          failureReason: undefined,
          note: "Bank transfer confirmed. Stablecoin delivery is delayed; do not transfer again.",
        },
      });
    }
    const settlement = await settlePaystackOnramp(store, order);
    if (settlement.delivered) {
      const live = await withLiveBalances(store.wallets[account.handle]);
      return NextResponse.json({ status: "success", order, wallet: live.wallet });
    }
    return NextResponse.json({
      status: "treasury_pending",
      order: {
        ...order,
        failureReason: undefined,
        note: "Bank transfer confirmed. Stablecoin delivery is delayed; do not transfer again.",
      },
    });
  }
  if (order.status === "success") {
    const live = await withLiveBalances(store.wallets[account.handle]);
    return NextResponse.json({ status: "success", order, wallet: live.wallet });
  }
  return NextResponse.json({ status: order.status === "created" ? providerStatus : order.status, order });
}
