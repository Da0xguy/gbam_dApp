"use client";
import { apiFetch } from "@/lib/api-fetch";
import { getAssetRateNgn } from "@/lib/rate";

import { useEffect, useState } from "react";
import { Check, Copy, Loader2, Sparkles } from "lucide-react";
import { formatNgn, shortAddress } from "@/lib/formatters";
import { buildSolanaPayUrl } from "@/lib/solana-uri";
import type { OrderRecord, RateInfo, StablecoinAsset, WalletProfile } from "@/lib/types";
import { SolanaPayQr } from "./SolanaPayQr";

interface ReceivePanelProps {
  wallet: WalletProfile;
  rate: RateInfo;
  onSimulateIncoming: (order: OrderRecord, updatedWallet: WalletProfile) => void;
}

export function ReceivePanel({
  wallet,
  rate,
  onSimulateIncoming,
}: ReceivePanelProps) {
  const [asset, setAsset] = useState<StablecoinAsset>("USDC");
  const [requestNgn, setRequestNgn] = useState("5000");
  const [reference, setReference] = useState("");
  const [copiedField, setCopiedField] = useState<"handle" | "link" | null>(null);
  const [simulating, setSimulating] = useState(false);

  const parsedNgn = Number(requestNgn);
  const validNgn = Number.isFinite(parsedNgn) && parsedNgn > 0;
  const requestedAmount = validNgn
    ? Number((parsedNgn / getAssetRateNgn(rate, asset)).toFixed(4))
    : undefined;

  useEffect(() => {
    let cancelled = false;
    async function refreshRef() {
      try {
        const res = await apiFetch("/api/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            amountNgn: validNgn ? parsedNgn : 5000,
            type: "send",
            asset,
          }),
        });
        const data = await res.json();
        if (!cancelled && data.reference) {
          setReference(data.reference);
        }
      } catch {
        if (!cancelled) {
          setReference(wallet.address);
        }
      }
    }
    refreshRef();
    return () => {
      cancelled = true;
    };
  }, [wallet.address, asset, parsedNgn, validNgn]);

  const solanaPayUrl = buildSolanaPayUrl({
    recipient: wallet.address,
    amount: requestedAmount,
    asset,
    reference: reference || wallet.address,
    label: `gbam · ${wallet.handle}`,
    message: validNgn
      ? `Pay ${wallet.handle} (${formatNgn(parsedNgn)})`
      : `Pay ${wallet.handle}`,
  });

  async function handleCopy(kind: "handle" | "link", text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(kind);
      setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  async function handleSimulateReceive() {
    setSimulating(true);
    try {
      const res = await apiFetch("/api/wallet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "simulate_receive",
          handle: wallet.handle,
          asset,
          amountNgn: validNgn ? parsedNgn : 5000,
          senderName: "chidi@gbam.sol",
        }),
      });
      const data = await res.json();
      if (res.ok && data.order && data.wallet) {
        onSimulateIncoming(data.order, data.wallet);
      }
    } finally {
      setSimulating(false);
    }
  }

  return (
    <div className="card-elevated rounded-[24px] p-6 sm:p-8 space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-normal tracking-[-0.02em] text-ink">
            Receive money
          </h2>
          <p className="text-sm text-ash-gray mt-1">
            Share <span className="text-ink font-medium">{wallet.handle}</span> or scan Solana Pay QR.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-full bg-subtle gap-1 shrink-0">
          {(["USDC", "USDG"] as const).map((coin) => (
            <button
              key={coin}
              type="button"
              onClick={() => setAsset(coin)}
              className={`min-h-[32px] px-3 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                asset === coin ? "bg-surface text-ink shadow-xs" : "text-ash-gray"
              }`}
            >
              {coin}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col items-center justify-center py-1">
        <SolanaPayQr value={solanaPayUrl} size={200} />
        <div className="mt-4 text-center space-y-1">
          <button
            type="button"
            onClick={() => handleCopy("handle", wallet.handle)}
            className="inline-flex items-center gap-2 min-h-[38px] px-4 rounded-full bg-subtle text-sm font-medium text-ink hover:opacity-85 transition-opacity cursor-pointer"
          >
            <span>{wallet.handle}</span>
            {copiedField === "handle" ? (
              <Check className="h-3.5 w-3.5 text-deep-verdant" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-ash-gray" />
            )}
          </button>
          <p className="text-xs font-mono text-ash-gray">
            SNS {wallet.snsSubdomain} · {shortAddress(wallet.address, 5)}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <label htmlFor="receive-amount" className="block text-sm text-ash-gray">
          Request amount in ₦ (optional)
        </label>
        <div className="relative">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-base text-ash-gray">
            ₦
          </span>
          <input
            id="receive-amount"
            type="number"
            min={0}
            step="500"
            value={requestNgn}
            onChange={(e) => setRequestNgn(e.target.value)}
            className="w-full min-h-[46px] rounded-2xl bg-canvas border border-border pl-9 pr-4 text-base tabular-nums text-ink focus:outline-none focus:border-electric-iris"
          />
        </div>
        {requestedAmount !== undefined && (
          <p className="text-xs text-ash-gray tabular-nums">
            QR requests {requestedAmount.toFixed(4)} {asset}
          </p>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <button
          type="button"
          onClick={() => handleCopy("link", solanaPayUrl)}
          className="flex-1 min-h-[46px] rounded-full bg-subtle hover:opacity-85 text-sm font-medium text-ink flex items-center justify-center gap-2 transition-opacity cursor-pointer whitespace-nowrap px-4"
        >
          {copiedField === "link" ? (
            <>
              <Check className="h-4 w-4 text-deep-verdant" />
              Link copied
            </>
          ) : (
            <>
              <Copy className="h-4 w-4 text-ash-gray" />
              Copy QR link
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handleSimulateReceive}
          disabled={simulating}
          className="flex-1 min-h-[46px] rounded-full bg-ink text-canvas disabled:opacity-50 text-sm font-medium flex items-center justify-center gap-2 transition-opacity hover:opacity-90 cursor-pointer whitespace-nowrap px-4"
        >
          {simulating ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          Simulate incoming pay
        </button>
      </div>
    </div>
  );
}
