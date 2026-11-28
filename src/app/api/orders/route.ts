import { NextRequest, NextResponse } from "next/server";
import { getNgnUsdRate, ngnToAsset } from "@/lib/rate";
import {
  generatePaymentReference,
  getTokenProgramForAsset,
  isValidSolanaAddress,
} from "@/lib/solana";
import { normalizeGbamHandle, resolveGbamHandleOrSns } from "@/lib/gbam-handles";
import { readStore, writeStore } from "@/lib/store";
import { getAuthenticatedAccount } from "@/lib/privy-server";
import type { CarrierCode, OrderRecord, StablecoinAsset } from "@/lib/types";

const VALID_CARRIERS: CarrierCode[] = ["MTN", "AIRTEL", "GLO", "9MOBILE"];

function normalizeNgPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("234") && digits.length === 13) {
    return `0${digits.slice(3)}`;
  }
  if (digits.startsWith("0") && digits.length === 11) {
    return digits;
  }
  return null;
}

export async function GET(request: NextRequest) {
  const account = await getAuthenticatedAccount(request);
  if (!account) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const handle = account.handle;
  const store = readStore();
  const orders = store.orders
    .filter((o) => o.accountHandle === handle)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return NextResponse.json({ orders });
}

export async function POST(request: NextRequest) {
  try {
    const account = await getAuthenticatedAccount(request);
    if (!account) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    const body = (await request.json()) as {
      type?: "airtime" | "data" | "electricity" | "send" | "crosschain";
      handle?: string;
      asset?: StablecoinAsset;
      amountNgn?: number;
      reference?: string;
      carrier?: CarrierCode;
      phoneNumber?: string;
      meterNumber?: string;
      disco?: string;
      dataPlanLabel?: string;
      recipient?: string;
      targetChain?: string;
      note?: string;
    };

    const handle = account.handle;
    const store = readStore();
    const wallet = store.wallets[handle];
    if (!wallet) {
      return NextResponse.json({ error: "Wallet account not found." }, { status: 404 });
    }

    if (body.type === "airtime" || body.type === "data" || body.type === "electricity") {
      return NextResponse.json(
        { error: "Bill fulfillment is unavailable until the provider integration is connected." },
        { status: 503 }
      );
    }

    const asset: StablecoinAsset = body.asset === "USDG" ? "USDG" : "USDC";
    const amountNgn = Number(body.amountNgn);
    if (!Number.isFinite(amountNgn) || amountNgn < 50 || amountNgn > 5_000_000) {
      return NextResponse.json(
        { error: "Amount must be between ₦50 and ₦5,000,000." },
        { status: 400 }
      );
    }

    const reference =
      body.reference && isValidSolanaAddress(body.reference)
        ? body.reference
        : await generatePaymentReference();

    const existing = store.orders.find((o) => o.reference === reference);
    if (existing) {
      return NextResponse.json({ order: existing });
    }

    const rate = await getNgnUsdRate();
    if (!rate.isLiveSource || !rate.cryptoUpdatedAt || rate.midRateNgn <= 0) {
      return NextResponse.json({ error: "Live FX and stablecoin market pricing are unavailable. Try again shortly." }, { status: 503 });
    }
    const amountUsdc = ngnToAsset(amountNgn, rate, asset, true);
    const now = new Date().toISOString();

    if (body.type === "crosschain") {
      const targetChain = body.targetChain?.trim() || "Base";
      const destAddress = body.recipient?.trim() || "0x71C...9A24";
      const routeLabel =
        asset === "USDC"
          ? `Circle CCTP → ${targetChain}`
          : `NEAR Intents (${asset}) → ${targetChain}`;

      const order: OrderRecord = {
        id: `ord_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        type: "crosschain",
        status: "created",
        accountHandle: wallet.handle,
        counterparty: `${targetChain} · ${destAddress.slice(0, 12)}`,
        asset,
        tokenProgram: getTokenProgramForAsset(asset),
        amountNgn,
        amountUsdc,
        midRateNgn: rate.midRateNgn,
        rateNgnPerUsd: rate.effectiveRateNgn,
        bufferPct: rate.bufferPct,
        rateSource: rate.source,
        feeSponsored: true,
        relayer: "Kora Relayer",
        routeLabel,
        reference,
        idempotencyKey: `gbam_xchain_${reference}`,
        note: body.note?.trim().slice(0, 80) || `Cross-chain ${asset} transfer`,
        createdAt: now,
        updatedAt: now,
      };

      store.orders.unshift(order);
      writeStore(store);
      return NextResponse.json({ order }, { status: 201 });
    }

    if (body.type === "send") {
      const recipientInput = body.recipient?.trim() ?? "";
      const resolved = await resolveGbamHandleOrSns(recipientInput);
      if (!resolved) {
        return NextResponse.json(
          { error: normalizeGbamHandle(recipientInput)
            ? `No gbam! wallet is linked to ${normalizeGbamHandle(recipientInput)} yet. Ask them to finish setup or use their Solana address.`
            : "Recipient handle or Solana address could not be resolved." },
          { status: 404 }
        );
      }
      if (resolved.source === "directory") {
        const directoryWallet = Object.values(store.wallets).find((profile) =>
          [profile.handle, profile.publicHandle].some((handle) => handle?.toLowerCase() === resolved.domain.toLowerCase())
        );
        const hasLinkedPrivyAccount = directoryWallet && Object.values(store.authAccounts ?? {}).some(
          (linkedAccount) => linkedAccount.handle === directoryWallet.handle && directoryWallet.address === resolved.address
        );
        if (!hasLinkedPrivyAccount) {
          return NextResponse.json(
            { error: "This gbam! handle is not linked to an active Privy wallet yet. Ask the recipient to sign in and finish setup, or use their Solana address." },
            { status: 400 }
          );
        }
      }
      if (resolved.domain === wallet.handle || resolved.address === wallet.address) {
        return NextResponse.json(
          { error: "You cannot send a transfer to your own wallet." },
          { status: 400 }
        );
      }

      const routeLabel = "Direct Solana transfer";

      const order: OrderRecord = {
        id: `ord_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        type: "send",
        status: "created",
        accountHandle: wallet.handle,
        counterparty: resolved.domain,
        counterpartyAddress: resolved.address,
        asset,
        tokenProgram: getTokenProgramForAsset(asset),
        amountNgn,
        amountUsdc,
        midRateNgn: rate.midRateNgn,
        rateNgnPerUsd: rate.effectiveRateNgn,
        bufferPct: rate.bufferPct,
        rateSource: rate.source,
        feeSponsored: false,
        relayer: "Sender wallet (SOL)",
        routeLabel,
        reference,
        idempotencyKey: `gbam_send_${reference}`,
        note: body.note?.trim().slice(0, 80) || "Transfer by @gbam.sol handle",
        createdAt: now,
        updatedAt: now,
      };

      store.orders.unshift(order);
      writeStore(store);
      return NextResponse.json({ order }, { status: 201 });
    }

    if (body.type === "electricity") {
      const meter = (body.meterNumber ?? "").replace(/\D/g, "");
      if (meter.length < 8 || meter.length > 13) {
        return NextResponse.json(
          { error: "Enter a valid 8–13 digit prepaid meter number." },
          { status: 400 }
        );
      }
      const disco = body.disco?.trim() || "EKEDC Prepaid";
      const order: OrderRecord = {
        id: `ord_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        type: "electricity",
        billCategory: "electricity",
        status: "created",
        accountHandle: wallet.handle,
        counterparty: `${disco} · ${meter}`,
        asset,
        tokenProgram: getTokenProgramForAsset(asset),
        amountNgn,
        amountUsdc,
        midRateNgn: rate.midRateNgn,
        rateNgnPerUsd: rate.effectiveRateNgn,
        bufferPct: rate.bufferPct,
        rateSource: rate.source,
        feeSponsored: true,
        relayer: "Kora Relayer",
        routeLabel: "Paystack Electricity",
        reference,
        idempotencyKey: `gbam_elec_${reference}`,
        note: `Prepaid meter ${meter}`,
        createdAt: now,
        updatedAt: now,
      };
      store.orders.unshift(order);
      writeStore(store);
      return NextResponse.json({ order }, { status: 201 });
    }

    // Airtime or Data order
    const phone = normalizeNgPhone(body.phoneNumber ?? "");
    if (!phone) {
      return NextResponse.json(
        { error: "Enter a valid 11-digit Nigerian phone number (e.g. 0803 123 4567)." },
        { status: 400 }
      );
    }

    const carrier: CarrierCode = VALID_CARRIERS.includes(body.carrier as CarrierCode)
      ? (body.carrier as CarrierCode)
      : "MTN";

    const isData = body.type === "data";
    const formattedPhone = `${phone.slice(0, 4)} ${phone.slice(4, 7)} ${phone.slice(7)}`;
    const order: OrderRecord = {
      id: `ord_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      type: isData ? "data" : "airtime",
      billCategory: isData ? "data" : "airtime",
      status: "created",
      accountHandle: wallet.handle,
      counterparty: isData
        ? `${carrier} ${body.dataPlanLabel || "Data"} · ${formattedPhone}`
        : `${carrier} · ${formattedPhone}`,
      asset,
      tokenProgram: getTokenProgramForAsset(asset),
      amountNgn,
      amountUsdc,
      midRateNgn: rate.midRateNgn,
      rateNgnPerUsd: rate.effectiveRateNgn,
      bufferPct: rate.bufferPct,
      rateSource: rate.source,
      feeSponsored: true,
      relayer: "Kora Relayer",
      routeLabel: isData ? "Paystack Data" : "Paystack Airtime",
      reference,
      idempotencyKey: `gbam_${reference}`,
      carrier,
      phoneNumber: phone,
      createdAt: now,
      updatedAt: now,
    };

    store.orders.unshift(order);
    writeStore(store);
    return NextResponse.json({ order }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Invalid order payload." }, { status: 400 });
  }
}
