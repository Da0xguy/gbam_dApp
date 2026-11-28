import { NextRequest, NextResponse } from "next/server";
import { generateDemoSignature } from "@/lib/solana";
import { readStore, writeStore } from "@/lib/store";
import { getAuthenticatedAccount } from "@/lib/privy-server";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const account = await getAuthenticatedAccount(request);
  if (!account) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const { id } = await context.params;
  const store = readStore();
  const order = store.orders.find((o) => o.id === id);

  if (!order) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }
  if (order.accountHandle !== account.handle) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }

  if (order.status === "refunded") {
    return NextResponse.json({
      order,
      wallet: store.wallets[order.accountHandle],
    });
  }

  if (order.status !== "failed_refund_needed") {
    return NextResponse.json(
      { error: "Only failed orders flagged for refund can be refunded." },
      { status: 409 }
    );
  }

  const wallet = store.wallets[order.accountHandle];
  if (!wallet) {
    return NextResponse.json({ error: "Wallet account not found." }, { status: 404 });
  }

  const asset = order.asset ?? "USDC";
  wallet.balances[asset] = Number(((wallet.balances[asset] ?? 0) + order.amountUsdc).toFixed(4));
  order.status = "refunded";
  order.refundSignature = generateDemoSignature(`refund_${order.reference}`);
  order.updatedAt = new Date().toISOString();

  writeStore(store);
  return NextResponse.json({ order, wallet });
}
