import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { ingestWalletActivityForSignature } from "@/lib/solana-activity";
import { readStore } from "@/lib/store";
import { SOLANA_NETWORK, type SolanaNetwork } from "@/lib/solana-network";

export const dynamic = "force-dynamic";

type HeliusTokenTransfer = {
  fromUserAccount?: string;
  toUserAccount?: string;
  fromTokenAccount?: string;
  toTokenAccount?: string;
};

type HeliusNativeTransfer = { fromUserAccount?: string; toUserAccount?: string };
type HeliusEvent = {
  signature?: string;
  tokenTransfers?: HeliusTokenTransfer[];
  nativeTransfers?: HeliusNativeTransfer[];
  accountData?: Array<{ account?: string }>;
};

function isNetwork(value: string | null): value is SolanaNetwork {
  return value === "mainnet" || value === "devnet" || value === "testnet";
}

function matchesSecret(received: string | null, expected: string): boolean {
  if (!received) return false;
  const actualBytes = Buffer.from(received);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}

export async function POST(request: NextRequest) {
  const network = request.nextUrl.searchParams.get("network");
  if (!isNetwork(network)) return NextResponse.json({ error: "A valid network is required." }, { status: 400 });
  if (network !== SOLANA_NETWORK) {
    return NextResponse.json({ error: `This app is currently configured for ${SOLANA_NETWORK}.` }, { status: 409 });
  }
  const secret = process.env[`HELIUS_WEBHOOK_AUTH_${network}`]?.trim();
  if (!secret) return NextResponse.json({ error: "Helius webhook authentication is not configured." }, { status: 503 });
  if (!matchesSecret(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "Unauthorized webhook." }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid webhook payload." }, { status: 400 });
  }
  const events = Array.isArray(payload) ? payload as HeliusEvent[] : [payload as HeliusEvent];
  if (!events.length || events.length > 100) {
    return NextResponse.json({ error: "Webhook event batch must contain 1 to 100 transactions." }, { status: 400 });
  }

  const store = readStore();
  const wallets = Object.values(store.wallets);
  let updatedWallets = 0;
  for (const event of events) {
    if (!event || typeof event.signature !== "string") continue;
    // Do not rely on the wallet owner appearing in an SPL transfer's account
    // list: the transaction normally references the owner's token account.
    // Verify the signature against each account's owned token accounts/RPC.
    for (const wallet of wallets) {
      if (await ingestWalletActivityForSignature(wallet.handle, event.signature)) updatedWallets += 1;
    }
  }

  return NextResponse.json({ received: events.length, updatedWallets });
}
