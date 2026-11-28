import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedAccount } from "@/lib/privy-server";
import { getLiveWalletBalances } from "@/lib/solana-balance";
import { buildStablecoinTransfer } from "@/lib/solana-transfer";
import { resolveGbamHandleOrSns } from "@/lib/gbam-handles";
import { readStore, writeStore } from "@/lib/store";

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
  if (order.type !== "send" || order.status !== "created") {
    return NextResponse.json({ error: "This order cannot be sent as a direct Solana transfer." }, { status: 400 });
  }

  const wallet = store.wallets[account.handle];
  if (!wallet) return NextResponse.json({ error: "Wallet account not found." }, { status: 404 });

  try {
    let recipientAddress = order.counterpartyAddress;
    if (!recipientAddress) {
      const resolved = await resolveGbamHandleOrSns(order.counterparty);
      if (!resolved) return NextResponse.json({ error: "The recipient name could not be resolved." }, { status: 400 });
      recipientAddress = resolved.address;
      order.counterpartyAddress = recipientAddress;
      writeStore(store);
    }

    if (recipientAddress === wallet.address) {
      return NextResponse.json({ error: "You cannot send a transfer to your own wallet." }, { status: 400 });
    }

    const live = await getLiveWalletBalances(wallet.address);
    if (live.status !== "live") {
      return NextResponse.json({ error: `Could not verify your ${live.network} balance. ${live.error}` }, { status: 503 });
    }
    const available = live.balances[order.asset];
    if (available < order.amountUsdc) {
      return NextResponse.json({
        error: `Insufficient ${order.asset} on ${live.network}. Need ${order.amountUsdc.toFixed(4)} ${order.asset}, available ${available.toFixed(4)} ${order.asset}.`,
      }, { status: 400 });
    }

    const prepared = await buildStablecoinTransfer({
      sender: wallet.address,
      recipient: recipientAddress,
      asset: order.asset,
      amount: order.amountUsdc,
    });
    return NextResponse.json(prepared, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not prepare the Solana transfer." },
      { status: 503 }
    );
  }
}
