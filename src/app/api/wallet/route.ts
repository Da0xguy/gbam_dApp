import { after, NextRequest, NextResponse } from "next/server";
import { assetToNgn, getNgnUsdRate } from "@/lib/rate";
import { getTotalStablecoinBalance, readStore, writeStore } from "@/lib/store";
import { getAuthenticatedAccount } from "@/lib/privy-server";
import type { SigningMode, StablecoinAsset } from "@/lib/types";
import { withLiveBalances } from "@/lib/solana-balance";
import { syncWalletOnchainActivity } from "@/lib/solana-activity";

const SIGNING_LABELS: Record<SigningMode, string> = {
  "embedded-google": "Google (Privy Embedded)",
  "embedded-apple": "Apple (Privy Embedded)",
};

export async function GET(request: NextRequest) {
  const account = await getAuthenticatedAccount(request);
  if (!account) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const handle = account.handle;
  const store = readStore();
  const wallet = store.wallets[handle];
  if (!wallet) return NextResponse.json({ error: "Wallet account not found." }, { status: 404 });
  after(() => syncWalletOnchainActivity(handle));
  const [rate, live] = await Promise.all([getNgnUsdRate(), withLiveBalances(wallet)]);

  const orders = store.orders
    .filter((o) => o.accountHandle === wallet.handle)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const totalStablecoin = getTotalStablecoinBalance(wallet);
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

    return NextResponse.json(
      { error: "This wallet action is unavailable until its on-chain settlement is connected." },
      { status: 409 }
    );
  } catch {
    return NextResponse.json({ error: "Unable to process wallet update." }, { status: 400 });
  }
}
