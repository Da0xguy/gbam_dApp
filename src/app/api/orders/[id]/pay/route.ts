import { NextRequest, NextResponse } from "next/server";
import { generateDemoSignature } from "@/lib/solana";
import { readStore, writeStore } from "@/lib/store";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const store = readStore();
  const order = store.orders.find((o) => o.id === id);

  if (!order) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }

  if (order.status !== "created") {
    return NextResponse.json({ order });
  }

  const wallet = store.wallets[order.accountHandle];
  if (!wallet) {
    return NextResponse.json({ error: "Wallet account not found." }, { status: 404 });
  }

  const asset = order.asset ?? "USDC";
  const available = wallet.balances[asset] ?? 0;

  if (available < order.amountUsdc) {
    return NextResponse.json(
      {
        error: `Insufficient ${asset} balance. Need ${order.amountUsdc.toFixed(4)} ${asset}, available ${available.toFixed(4)} ${asset}.`,
      },
      { status: 400 }
    );
  }

  wallet.balances[asset] = Number((available - order.amountUsdc).toFixed(4));
  order.solanaSignature = generateDemoSignature(order.reference);
  order.status = order.type === "send" || order.type === "crosschain" ? "success" : "paid";
  order.updatedAt = new Date().toISOString();

  // Credit recipient wallet if sending to a known local handle
  if (order.type === "send" && store.wallets[order.counterparty]) {
    const recipientWallet = store.wallets[order.counterparty];
    recipientWallet.balances[asset] = Number(
      ((recipientWallet.balances[asset] ?? 0) + order.amountUsdc).toFixed(4)
    );
    store.orders.unshift({
      id: `ord_${Date.now().toString(36)}_rx`,
      type: "receive",
      status: "success",
      accountHandle: recipientWallet.handle,
      counterparty: wallet.handle,
      asset,
      tokenProgram: order.tokenProgram,
      amountNgn: order.amountNgn,
      amountUsdc: order.amountUsdc,
      midRateNgn: order.midRateNgn,
      rateNgnPerUsd: order.rateNgnPerUsd,
      bufferPct: 0,
      rateSource: order.rateSource,
      feeSponsored: true,
      relayer: "Kora Relayer",
      routeLabel: order.routeLabel,
      reference: order.reference,
      idempotencyKey: `${order.idempotencyKey}_rx`,
      solanaSignature: order.solanaSignature,
      note: order.note,
      createdAt: order.updatedAt,
      updatedAt: order.updatedAt,
    });
  }

  writeStore(store);
  return NextResponse.json({ order, wallet });
}
