import { NextRequest, NextResponse } from "next/server";
import { assetToNgn, getNgnUsdRate, getAssetRateNgn, ngnToAsset } from "@/lib/rate";
import {
  generateDemoSignature,
  generatePaymentReference,
  getTokenProgramForAsset,
} from "@/lib/solana";
import { getTotalStablecoinBalance, readStore, writeStore } from "@/lib/store";
import { getAuthenticatedAccount } from "@/lib/privy-server";
import type { OrderRecord, SigningMode, StablecoinAsset } from "@/lib/types";
import { withLiveBalances } from "@/lib/solana-balance";
import { syncWalletOnchainActivity } from "@/lib/solana-activity";

const SIGNING_LABELS: Record<SigningMode, string> = {
  "embedded-google": "Google (Privy Embedded)",
  "embedded-apple": "Apple (Privy Embedded)",
};

const NUBAN_NAMES = [
  "Chidi Okafor",
  "Amina Bello",
  "Kemi Adeyinka",
  "Ibrahim Musa",
  "Ngozi Eze",
  "Toluwase Balogun",
];

function resolveNubanName(bankName: string, accountNumber: string): string {
  if (accountNumber === "0149281740") return "Chidi Okafor";
  let sum = 0;
  for (let i = 0; i < accountNumber.length; i++) {
    sum += accountNumber.charCodeAt(i);
  }
  for (let i = 0; i < bankName.length; i++) {
    sum += bankName.charCodeAt(i);
  }
  return NUBAN_NAMES[sum % NUBAN_NAMES.length];
}

export async function GET(request: NextRequest) {
  const account = await getAuthenticatedAccount(request);
  if (!account) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const handle = account.handle;
  await syncWalletOnchainActivity(handle);
  const store = readStore();
  const wallet = store.wallets[handle];
  if (!wallet) return NextResponse.json({ error: "Wallet account not found." }, { status: 404 });
  const rate = await getNgnUsdRate();

  const orders = store.orders
    .filter((o) => o.accountHandle === wallet.handle)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const totalStablecoin = getTotalStablecoinBalance(wallet);
  const live = await withLiveBalances(wallet);
  const liveTotal = live.wallet.balances.USDC + live.wallet.balances.USDG;

  return NextResponse.json(
    {
      ...live,
      totalStablecoin: live.balanceStatus !== "unavailable" ? liveTotal : totalStablecoin,
      nairaBalance:
        assetToNgn(live.balanceStatus !== "unavailable" ? live.wallet.balances.USDC : wallet.balances.USDC, rate, "USDC") +
        assetToNgn(live.balanceStatus !== "unavailable" ? live.wallet.balances.USDG : wallet.balances.USDG, rate, "USDG"),
      rate,
      orders,
      agentPasses: store.agentPasses.filter((pass) => pass.ownerHandle === wallet.handle),
      paymentRequests: store.paymentRequests.filter((item) => item.ownerHandle === wallet.handle),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: NextRequest) {
  try {
    const account = await getAuthenticatedAccount(request);
    if (!account) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    const body = (await request.json()) as {
      action?:
        | "onramp"
        | "cashout"
        | "simulate_receive"
        | "switch_signing_mode"
        | "pay_request"
        | "swap"
        | "agent_spend"
        | "resolve_nuban";
      handle?: string;
      amountNgn?: number;
      asset?: StablecoinAsset;
      toAsset?: StablecoinAsset;
      senderName?: string;
      bankName?: string;
      accountNumber?: string;
      accountName?: string;
      routeLabel?: string;
      signingMode?: SigningMode;
      email?: string;
      requestId?: string;
      agentPassId?: string;
    };

    const handle = account.handle;
    const store = readStore();
    const wallet = store.wallets[handle];
    if (!wallet) return NextResponse.json({ error: "Wallet account not found." }, { status: 404 });

    if (body.action === "resolve_nuban") {
      const acct = (body.accountNumber ?? "").replace(/\D/g, "");
      const bank = body.bankName?.trim() || "GTBank";
      if (!/^\d{10}$/.test(acct)) {
        return NextResponse.json({ error: "Enter a 10-digit NUBAN." }, { status: 400 });
      }
      return NextResponse.json({
        verified: true,
        bankName: bank,
        accountNumber: acct,
        accountName: resolveNubanName(bank, acct),
      });
    }

    if (body.action === "switch_signing_mode" && body.signingMode) {
      if (SIGNING_LABELS[body.signingMode]) {
        wallet.signingMode = body.signingMode;
        wallet.provider = SIGNING_LABELS[body.signingMode];
        if (body.email && body.email.includes("@")) {
          wallet.email = body.email.trim().slice(0, 64);
        }
        writeStore(store);
      }
      return NextResponse.json({ wallet });
    }

    const rate = await getNgnUsdRate();
    if (!rate.isLiveSource || !rate.cryptoUpdatedAt || rate.midRateNgn <= 0) {
      return NextResponse.json({ error: "Live FX and stablecoin market pricing are unavailable. Try again shortly." }, { status: 503 });
    }
    const asset: StablecoinAsset = body.asset === "USDG" ? "USDG" : "USDC";
    const now = new Date().toISOString();

    if (body.action === "agent_spend" && body.agentPassId) {
      const pass = store.agentPasses.find((p) => p.id === body.agentPassId && p.ownerHandle === wallet.handle);
      if (!pass) {
        return NextResponse.json({ error: "Agent pass not found." }, { status: 404 });
      }
      if (pass.status !== "active") {
        return NextResponse.json(
          { error: `${pass.name} is revoked. Restore it before spending.` },
          { status: 403 }
        );
      }
      const spendNgn = Number(body.amountNgn ?? 1500);
      if (!Number.isFinite(spendNgn) || spendNgn < 100) {
        return NextResponse.json({ error: "Invalid agent spend amount." }, { status: 400 });
      }
      const spendUsdc = ngnToAsset(spendNgn, rate, pass.asset, true);
      const spentTodayNgn = pass.spentTodayUsdc * getAssetRateNgn(rate, pass.asset);
      if (spentTodayNgn + spendNgn > pass.dailyLimitNgn) {
        return NextResponse.json(
          {
            error: `Exceeds ${pass.name} daily cap of ₦${pass.dailyLimitNgn.toLocaleString("en-NG")}.`,
          },
          { status: 403 }
        );
      }
      if ((wallet.balances[pass.asset] ?? 0) < spendUsdc) {
        return NextResponse.json(
          { error: `Insufficient ${pass.asset} balance for agent spend.` },
          { status: 400 }
        );
      }
      wallet.balances[pass.asset] = Number((wallet.balances[pass.asset] - spendUsdc).toFixed(4));
      pass.spentTodayUsdc = Number((pass.spentTodayUsdc + spendUsdc).toFixed(4));
      const reference = await generatePaymentReference();
      const order: OrderRecord = {
        id: `ord_${Date.now().toString(36)}`,
        type: "airtime",
        status: "success",
        accountHandle: wallet.handle,
        counterparty: `${pass.name} · Auto-Bill`,
        asset: pass.asset,
        tokenProgram: getTokenProgramForAsset(pass.asset),
        amountNgn: spendNgn,
        amountUsdc: spendUsdc,
        midRateNgn: rate.midRateNgn,
        rateNgnPerUsd: rate.effectiveRateNgn,
        bufferPct: rate.bufferPct,
        rateSource: rate.source,
        feeSponsored: true,
        relayer: "Kora Relayer",
        routeLabel: `Agent Pass (${pass.name})`,
        reference,
        idempotencyKey: `gbam_agent_${reference}`,
        solanaSignature: generateDemoSignature(`agent_${reference}`),
        note: "Delegated daily-capped agent spend",
        createdAt: now,
        updatedAt: now,
      };
      store.orders.unshift(order);
      writeStore(store);
      return NextResponse.json({ wallet, order, agentPasses: store.agentPasses.filter((item) => item.ownerHandle === wallet.handle) });
    }

    if (body.action === "pay_request" && body.requestId) {
      const reqItem = store.paymentRequests.find((r) => r.id === body.requestId);
      if (!reqItem) {
        return NextResponse.json({ error: "Payment request not found." }, { status: 404 });
      }
      if (reqItem.status === "paid") {
        return NextResponse.json({ wallet, paymentRequests: store.paymentRequests.filter((item) => item.ownerHandle === wallet.handle) });
      }
      const reqAsset = reqItem.asset;
      if ((wallet.balances[reqAsset] ?? 0) < reqItem.amountUsdc) {
        return NextResponse.json(
          { error: `Insufficient ${reqAsset} balance to settle request.` },
          { status: 400 }
        );
      }
      wallet.balances[reqAsset] = Number(
        (wallet.balances[reqAsset] - reqItem.amountUsdc).toFixed(4)
      );
      reqItem.status = "paid";
      const order: OrderRecord = {
        id: `ord_${Date.now().toString(36)}`,
        type: "send",
        status: "success",
        accountHandle: wallet.handle,
        counterparty: reqItem.fromHandle,
        asset: reqAsset,
        tokenProgram: getTokenProgramForAsset(reqAsset),
        amountNgn: reqItem.amountNgn,
        amountUsdc: reqItem.amountUsdc,
        midRateNgn: rate.midRateNgn,
        rateNgnPerUsd: rate.midRateNgn,
        bufferPct: 0,
        rateSource: rate.source,
        feeSponsored: true,
        relayer: "Kora Relayer",
        routeLabel: "Request Settled · @gbam.sol",
        reference: reqItem.reference,
        idempotencyKey: `gbam_req_${reqItem.id}`,
        solanaSignature: generateDemoSignature(`req_${reqItem.reference}`),
        note: reqItem.note,
        createdAt: now,
        updatedAt: now,
      };
      store.orders.unshift(order);
      writeStore(store);
      return NextResponse.json({
        wallet,
        order,
        paymentRequests: store.paymentRequests.filter((item) => item.ownerHandle === wallet.handle),
      });
    }

    if (body.action === "swap") {
      const amountNgn = Number(body.amountNgn);
      const fromAsset: StablecoinAsset = asset;
      const toAsset: StablecoinAsset = fromAsset === "USDC" ? "USDG" : "USDC";
      const sourceAmount = ngnToAsset(amountNgn, rate, fromAsset);
      const targetAmount = ngnToAsset(amountNgn, rate, toAsset);
      if (!Number.isFinite(amountNgn) || amountNgn < 100 || sourceAmount <= 0 || targetAmount <= 0) {
        return NextResponse.json({ error: "Enter a valid swap amount (min ₦100)." }, { status: 400 });
      }
      if ((wallet.balances[fromAsset] ?? 0) < sourceAmount) {
        return NextResponse.json({ error: `Insufficient ${fromAsset} balance.` }, { status: 400 });
      }
      wallet.balances[fromAsset] = Number((wallet.balances[fromAsset] - sourceAmount).toFixed(4));
      wallet.balances[toAsset] = Number((wallet.balances[toAsset] + targetAmount).toFixed(4));
      if (toAsset === "USDG") wallet.usdgAtaInitialized = true;
      const reference = await generatePaymentReference();
      const order: OrderRecord = {
        id: `ord_${Date.now().toString(36)}`,
        type: "send",
        status: "success",
        accountHandle: wallet.handle,
        counterparty: `${fromAsset} → ${toAsset}`,
        asset: toAsset,
        tokenProgram: getTokenProgramForAsset(toAsset),
        amountNgn,
        amountUsdc: targetAmount,
        midRateNgn: rate.midRateNgn,
        rateNgnPerUsd: rate.midRateNgn,
        bufferPct: 0,
        rateSource: "Jupiter Swap · 0.05% stablecoin spread",
        feeSponsored: true,
        relayer: "Kora Relayer",
        routeLabel: `Stablecoin swap (${fromAsset} → ${toAsset})`,
        reference,
        idempotencyKey: `gbam_swap_${reference}`,
        solanaSignature: generateDemoSignature(`swap_${reference}`),
        note: "Self-custodial multi-stablecoin rebalance",
        createdAt: now,
        updatedAt: now,
      };
      store.orders.unshift(order);
      writeStore(store);
      return NextResponse.json({ wallet, order, rate });
    }

    const amountNgn = Number(body.amountNgn);
    if (!Number.isFinite(amountNgn) || amountNgn < 100 || amountNgn > 5_000_000) {
      return NextResponse.json(
        { error: "Enter an amount between ₦100 and ₦5,000,000." },
        { status: 400 }
      );
    }

    const reference = await generatePaymentReference();

    if (body.action === "cashout") {
      return NextResponse.json(
        { error: "Cashout is unavailable until the treasury program can verify and settle the user's on-chain deposit." },
        { status: 409 }
      );
    }

    if (body.action === "onramp") {
      return NextResponse.json(
        { error: "Use the Paystack deposit flow to create and verify an NGN payment." },
        { status: 409 }
      );
    }

    // On-ramp or incoming Solana Pay simulation
    const amountUsdc = ngnToAsset(amountNgn, rate, asset);
    wallet.balances[asset] = Number(((wallet.balances[asset] ?? 0) + amountUsdc).toFixed(4));
    if (asset === "USDG") wallet.usdgAtaInitialized = true;

    const isReceive = body.action === "simulate_receive";
    const isCrossChain = body.routeLabel?.includes("CCTP") || body.routeLabel?.includes("NEAR");

    const order: OrderRecord = {
      id: `ord_${Date.now().toString(36)}`,
      type: isReceive ? "receive" : isCrossChain ? "crosschain" : "onramp",
      status: "success",
      accountHandle: wallet.handle,
      counterparty: isReceive
        ? body.senderName?.trim() || "chidi@gbam.sol"
        : body.routeLabel || "Nigerian Bank Transfer (Demo)",
      asset,
      tokenProgram: getTokenProgramForAsset(asset),
      amountNgn,
      amountUsdc,
      midRateNgn: rate.midRateNgn,
      rateNgnPerUsd: rate.midRateNgn,
      bufferPct: 0,
      rateSource: rate.source,
      feeSponsored: true,
      relayer: "Kora Relayer",
      routeLabel:
        body.routeLabel ??
        (isReceive
          ? "Solana Pay QR"
          : "Wallet deposit"),
      reference,
      idempotencyKey: `gbam_in_${reference}`,
      solanaSignature: generateDemoSignature(`in_${reference}`),
      note: isReceive ? "Instant @gbam.sol receipt" : `Credited as ${asset}`,
      createdAt: now,
      updatedAt: now,
    };
    store.orders.unshift(order);
    writeStore(store);
    return NextResponse.json({ wallet, order, rate });
  } catch {
    return NextResponse.json({ error: "Unable to process wallet update." }, { status: 400 });
  }
}
