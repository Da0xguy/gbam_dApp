"use client";
import { apiFetch } from "@/lib/api-fetch";

import { useState } from "react";
import { Loader2, RotateCcw, X } from "lucide-react";
import { CopyButton } from "./CopyButton";
import {
  formatNgn,
  getOrderStatusLabel,
  relativeTime,
  shortAddress,
} from "@/lib/formatters";
import type { OrderRecord, WalletProfile } from "@/lib/types";

interface OrderDetailModalProps {
  order: OrderRecord;
  onClose: () => void;
  onRefunded: (order: OrderRecord, wallet: WalletProfile) => void;
}

function getDisplayRoute(order: OrderRecord): string {
  const route = order.routeLabel ?? "Solana";
  if (order.idempotencyKey.startsWith("onchain:")) return "Solana transfer";
  if (/jupiter/i.test(route)) return "Stablecoin swap via Jupiter";
  if (/lazy.*ata|direct.*(?:spl|token-2022)/i.test(route)) {
    return order.type === "receive" || order.type === "onramp"
      ? "Wallet deposit"
      : "Solana transfer";
  }
  return route
    .replace(/\s*\([^)]*(?:Token-2022|SPL)[^)]*\)/gi, "")
    .replace(/\bToken-2022\b|\bSPL Token\b|\bSPL\b/gi, "")
    .replace(/\s*·\s*SNS\b/gi, "")
    .replace(/\s+/g, " ")
    .trim() || "Solana transfer";
}

export function OrderDetailModal({
  order,
  onClose,
  onRefunded,
}: OrderDetailModalProps) {
  const [refunding, setRefunding] = useState(false);
  const [checkingDelivery, setCheckingDelivery] = useState(false);
  const [deliveryMessage, setDeliveryMessage] = useState<string | null>(null);

  async function handleRefund() {
    setRefunding(true);
    try {
      const res = await apiFetch(`/api/orders/${order.id}/refund`, {
        method: "POST",
      });
      const data = await res.json();
      if (res.ok && data.order && data.wallet) {
        onRefunded(data.order, data.wallet);
        onClose();
      }
    } finally {
      setRefunding(false);
    }
  }

  async function handleCheckDepositDelivery() {
    if (!order.paystackReference) return;
    setCheckingDelivery(true);
    setDeliveryMessage(null);
    try {
      const response = await apiFetch(`/api/paystack/deposits?reference=${encodeURIComponent(order.paystackReference)}&retry=1`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not check the deposit yet.");
      if (data.status === "success" && data.order && data.wallet) {
        onRefunded(data.order as OrderRecord, data.wallet as WalletProfile);
        onClose();
      } else {
        setDeliveryMessage("Your bank transfer is confirmed. Stablecoin delivery is still pending; do not transfer again.");
      }
    } catch {
      setDeliveryMessage("Your bank transfer is confirmed. We could not check delivery just now; do not transfer again.");
    } finally {
      setCheckingDelivery(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-detail-title"
    >
      <div className="w-full min-w-0 max-h-[92dvh] overflow-y-auto sm:max-w-md rounded-t-[24px] sm:rounded-[24px] bg-surface p-4 sm:p-8 space-y-6 border border-border">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-ash-gray">
              {getOrderStatusLabel(order.type, order.status)} · {relativeTime(order.createdAt)}
            </p>
            <h3
              id="order-detail-title"
              className="text-2xl font-normal tracking-[-0.03em] text-ink mt-1 tabular-nums"
            >
              {formatNgn(order.amountNgn)}
            </h3>
            <p className="mt-0.5 break-words text-sm text-ash-gray tabular-nums">
              {order.amountUsdc.toFixed(4)} {order.asset} · {order.counterparty}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close transaction receipt"
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-full text-ash-gray hover:text-ink cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="rounded-2xl bg-subtle/70 p-5 space-y-3 text-sm">
          <div className="flex min-w-0 items-start justify-between gap-3">
            <span className="shrink-0 text-ash-gray">Route</span>
            <span className="min-w-0 break-words text-right text-xs text-ink">{getDisplayRoute(order)}</span>
          </div>
          <div className="flex min-w-0 items-start justify-between gap-3">
            <span className="shrink-0 text-ash-gray">Network fee</span>
            <span className="min-w-0 break-words text-right text-xs font-medium text-ash-gray">{order.feeSponsored ? `Sponsored · ${order.relayer}` : `Paid in SOL · ${order.relayer}`}</span>
          </div>
          <div className="flex min-w-0 items-start justify-between gap-3">
            <span className="shrink-0 text-ash-gray">Locked rate vs mid</span>
            <span className="min-w-0 break-words text-right text-xs text-ink tabular-nums">
              ₦{order.rateNgnPerUsd.toLocaleString("en-NG")} / ₦
              {order.midRateNgn.toLocaleString("en-NG")}
            </span>
          </div>
          <div className="flex min-w-0 items-center justify-between gap-2">
            <span className="shrink-0 text-ash-gray">Reference</span>
            <div className="flex min-w-0 items-center gap-1">
              <span title={order.reference} className="min-w-0 truncate font-mono text-xs text-ink">{shortAddress(order.reference, 6)}</span>
              <CopyButton value={order.reference} label="transaction reference" />
            </div>
          </div>
          {order.solanaSignature && (
            <div className="flex min-w-0 items-center justify-between gap-2">
              <span className="shrink-0 text-ash-gray">Solana tx</span>
              <div className="flex min-w-0 items-center gap-1">
                <a
                href={order.solanaNetwork === "mainnet"
                  ? `https://explorer.solana.com/tx/${order.solanaSignature}`
                  : `https://explorer.solana.com/tx/${order.solanaSignature}?cluster=${order.solanaNetwork ?? "devnet"}`}
                target="_blank"
                rel="noreferrer"
                title={order.solanaSignature}
                className="min-w-0 truncate font-mono text-xs text-electric-iris underline underline-offset-2"
              >
                {shortAddress(order.solanaSignature, 7)}
              </a>
                <CopyButton value={order.solanaSignature} label="Solana transaction signature" />
              </div>
            </div>
          )}
          {order.paystackReference && (
            <div className="flex min-w-0 items-center justify-between gap-2">
              <span className="shrink-0 text-ash-gray">Paystack ref</span>
              <div className="flex min-w-0 items-center gap-1">
                <span title={order.paystackReference} className="min-w-0 truncate font-mono text-xs text-ink">{shortAddress(order.paystackReference, 8)}</span>
                <CopyButton value={order.paystackReference} label="Paystack reference" />
              </div>
            </div>
          )}
          {order.refundSignature && (
            <div className="flex min-w-0 items-center justify-between gap-2">
              <span className="shrink-0 text-ash-gray">Refund tx</span>
              <div className="flex min-w-0 items-center gap-1">
                <span title={order.refundSignature} className="min-w-0 truncate font-mono text-xs text-deep-verdant">{shortAddress(order.refundSignature, 7)}</span>
                <CopyButton value={order.refundSignature} label="refund transaction signature" />
              </div>
            </div>
          )}
        </div>

        {order.status === "failed_refund_needed" && (
          <div className="space-y-3">
            <p className="break-words text-xs leading-relaxed text-red-700 dark:text-red-400">
              {order.failureReason ??
                "Paystack fulfillment failed after on-chain confirmation."}
            </p>
            <button
              type="button"
              onClick={handleRefund}
              disabled={refunding}
              className="w-full min-h-[48px] rounded-full bg-electric-iris hover:bg-electric-iris-hover text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {refunding ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
              Claim instant {order.amountUsdc.toFixed(4)} {order.asset} refund
            </button>
          </div>
        )}

        {order.type === "onramp" && order.status === "paid" && (
          <div className="space-y-3 rounded-2xl border border-saffron-spark/30 bg-saffron-spark/10 p-4">
            <p className="text-sm leading-6 text-ink">Your bank transfer is confirmed. Stablecoin delivery is delayed while we resolve an issue. Please do not transfer again.</p>
            {deliveryMessage && <p role="status" className="text-xs leading-5 text-ash-gray">{deliveryMessage}</p>}
            <button type="button" onClick={() => void handleCheckDepositDelivery()} disabled={checkingDelivery} className="w-full min-h-[44px] rounded-full bg-ink text-canvas text-sm font-medium disabled:opacity-50">
              {checkingDelivery ? "Checking delivery…" : "Check delivery"}
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] rounded-full bg-canvas border border-border text-sm font-medium text-ink hover:border-ink transition-colors cursor-pointer"
        >
          Close
        </button>
      </div>
    </div>
  );
}
