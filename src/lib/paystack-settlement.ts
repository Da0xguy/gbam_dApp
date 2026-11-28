import { SOLANA_NETWORK } from "@/lib/solana-network";
import { releaseTreasuryOnramp } from "@/lib/treasury-program";
import { writeStore } from "@/lib/store";
import type { OrderRecord, StoreSnapshot } from "@/lib/types";

export async function settlePaystackOnramp(store: StoreSnapshot, order: OrderRecord) {
  if (order.type !== "onramp" || order.status !== "paid" || !order.paystackReference) {
    return { delivered: order.status === "success" };
  }
  const wallet = store.wallets[order.accountHandle];
  if (!wallet) return { delivered: false, error: "Deposit wallet no longer exists." };
  try {
    const result = await releaseTreasuryOnramp({
      orderReference: order.id,
      paystackReference: order.paystackReference,
      beneficiary: wallet.address,
      asset: order.asset,
      tokenAmount: order.amountUsdc,
      spreadAmount: order.spreadUsdc ?? 0,
      amountNgn: order.amountNgn,
      rateNgnPerUsd: order.rateNgnPerUsd,
    });
    order.solanaSignature = result.signature;
    order.solanaNetwork = SOLANA_NETWORK;
    order.status = "success";
    order.feeSponsored = true;
    order.relayer = "Gbam Devnet Treasury";
    order.note = `Paystack payment confirmed, ${order.asset} delivered, and the embedded FX spread sent to the settlement wallet.`;
    order.failureReason = undefined;
    order.updatedAt = new Date().toISOString();
    writeStore(store);
    return { delivered: true, signature: result.signature };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Treasury settlement is pending.";
    order.note = "Bank transfer confirmed. Stablecoin delivery is delayed; do not transfer again.";
    order.failureReason = message;
    order.updatedAt = new Date().toISOString();
    writeStore(store);
    return { delivered: false, error: message };
  }
}
