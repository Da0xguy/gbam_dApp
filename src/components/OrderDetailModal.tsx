"use client";

import { useState } from "react";
import { Loader2, RotateCcw, X } from "lucide-react";
import {
  formatNgn,
  getStatusLabel,
  relativeTime,
  shortAddress,
} from "@/lib/formatters";
import type { OrderRecord, WalletProfile } from "@/lib/types";

interface OrderDetailModalProps {
  order: OrderRecord;
  onClose: () => void;
  onRefunded: (order: OrderRecord, wallet: WalletProfile) => void;
}

export function OrderDetailModal({
  order,
  onClose,
  onRefunded,
}: OrderDetailModalProps) {
  const [refunding, setRefunding] = useState(false);

  async function handleRefund() {
    setRefunding(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/refund`, {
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

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-detail-title"
    >
      <div className="w-full sm:max-w-md rounded-t-[24px] sm:rounded-[24px] bg-surface p-6 sm:p-8 space-y-6 border border-border">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs text-ash-gray">
              {getStatusLabel(order.status)} · {relativeTime(order.createdAt)}
            </p>
            <h3
              id="order-detail-title"
              className="text-2xl font-normal tracking-[-0.03em] text-ink mt-1 tabular-nums"
            >
              {formatNgn(order.amountNgn)}
            </h3>
            <p className="text-sm text-ash-gray mt-0.5 tabular-nums">
              {order.amountUsdc.toFixed(4)} {order.asset} ({order.tokenProgram}) · {order.counterparty}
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
          <div className="flex items-center justify-between gap-4">
            <span className="text-ash-gray">Route</span>
            <span className="text-xs text-ink text-right">{order.routeLabel ?? "Solana"}</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-ash-gray">Network fee</span>
            <span className="text-xs text-deep-verdant font-medium">
              ₦0 · {order.relayer}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-ash-gray">Locked rate vs mid</span>
            <span className="text-xs text-ink tabular-nums">
              ₦{order.rateNgnPerUsd.toLocaleString("en-NG")} / ₦
              {order.midRateNgn.toLocaleString("en-NG")}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-ash-gray">Reference</span>
            <span className="font-mono text-xs text-ink">
              {shortAddress(order.reference, 6)}
            </span>
          </div>
          {order.solanaSignature && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-ash-gray">Solana tx</span>
              <span className="font-mono text-xs text-ink">
                {shortAddress(order.solanaSignature, 7)}
              </span>
            </div>
          )}
          {order.paystackReference && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-ash-gray">Paystack ref</span>
              <span className="font-mono text-xs text-ink">{order.paystackReference}</span>
            </div>
          )}
          {order.refundSignature && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-ash-gray">Refund tx</span>
              <span className="font-mono text-xs text-deep-verdant">
                {shortAddress(order.refundSignature, 7)}
              </span>
            </div>
          )}
        </div>

        {order.status === "failed_refund_needed" && (
          <div className="space-y-3">
            <p className="text-xs text-red-700 dark:text-red-400 leading-relaxed">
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
