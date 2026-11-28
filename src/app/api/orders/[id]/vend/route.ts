import { NextRequest, NextResponse } from "next/server";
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

  // Idempotency guard: never vend twice for the same reference
  if (order.status === "success" || order.status === "failed_refund_needed" || order.status === "refunded") {
    return NextResponse.json({
      order,
      wallet: store.wallets[order.accountHandle],
      idempotentReplay: true,
    });
  }

  if (order.status === "created") {
    return NextResponse.json(
      { error: "On-chain USDC payment must be confirmed before calling Paystack." },
      { status: 409 }
    );
  }

  order.status = "failed_refund_needed";
  order.failureReason = "Bill fulfillment is unavailable. Your confirmed payment needs a refund.";
  order.updatedAt = new Date().toISOString();
  writeStore(store);
  return NextResponse.json({ order, wallet: store.wallets[order.accountHandle] });
}