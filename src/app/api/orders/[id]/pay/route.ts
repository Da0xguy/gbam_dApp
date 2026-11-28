import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedAccount } from "@/lib/privy-server";
import { withLiveBalances } from "@/lib/solana-balance";
import { verifyStablecoinTransfer } from "@/lib/solana-transfer";
import { readStore, writeStore } from "@/lib/store";

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const account = await getAuthenticatedAccount(request);
  if (!account) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const { id } = await context.params;
  const store = readStore();
  const order = store.orders.find((item) => item.id === id && item.accountHandle === account.handle);
  if (!order) return NextResponse.json({ error: "Order not found." }, { status: 404 });
  const wallet = store.wallets[account.handle];
  if (!wallet) return NextResponse.json({ error: "Wallet account not found." }, { status: 404 });

  if (order.status === "success" && order.solanaSignature) {
    return NextResponse.json({ order, ...(await withLiveBalances(wallet)) });
  }
  if (order.type !== "send" || order.status !== "created" || !order.counterpartyAddress) {
    return NextResponse.json({ error: "This order is not ready for a direct Solana transfer." }, { status: 400 });
  }

  let body: { signature?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "A Solana transaction signature is required." }, { status: 400 });
  }
  const signature = body.signature?.trim();
  if (!signature || !/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(signature)) {
    return NextResponse.json({ error: "Enter a valid Solana transaction signature." }, { status: 400 });
  }

  try {
    let verification: Awaited<ReturnType<typeof verifyStablecoinTransfer>> = { confirmed: false, network: "devnet" };
    for (let attempt = 0; attempt < 12; attempt++) {
      verification = await verifyStablecoinTransfer({
        signature,
        sender: wallet.address,
        recipient: order.counterpartyAddress,
        asset: order.asset,
        amount: order.amountUsdc,
      });
      if (verification.confirmed) break;
      await wait(750);
    }
    if (!verification.confirmed) {
      return NextResponse.json(
        { error: `The transfer has not appeared as confirmed on ${verification.network} yet. Refresh activity in a few seconds.` },
        { status: 409 }
      );
    }

    order.solanaSignature = signature;
    order.solanaNetwork = verification.network;
    order.idempotencyKey = `onchain:${verification.network}:${signature}:${verification.mint}`;
    order.status = "success";
    order.feeSponsored = false;
    order.relayer = "Sender wallet (SOL)";
    order.updatedAt = new Date().toISOString();
    writeStore(store);

    return NextResponse.json({ order, ...(await withLiveBalances(wallet)) });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not verify the Solana transfer." },
      { status: 400 }
    );
  }
}
