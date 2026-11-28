"use client";
import { apiFetch } from "@/lib/api-fetch";
import { assetToNgn, getAssetRateNgn } from "@/lib/rate";

import { useState } from "react";
import { ArrowLeftRight, Bot, CheckCircle2, Loader2, Play, Plus, Send, Shield } from "lucide-react";
import { formatNgn, relativeTime } from "@/lib/formatters";
import type {
  AgentPass,
  OrderRecord,
  PaymentRequest,
  RateInfo,
  StablecoinAsset,
  WalletProfile,
} from "@/lib/types";

interface EarnViewProps {
  wallet: WalletProfile;
  rate: RateInfo;
  agentPasses: AgentPass[];
  paymentRequests: PaymentRequest[];
  onWalletUpdated: (order: OrderRecord | null, wallet: WalletProfile) => void;
  onAgentPassesChanged: (passes: AgentPass[]) => void;
  onRequestsChanged: (requests: PaymentRequest[]) => void;
}

export function EarnView({
  wallet,
  rate,
  agentPasses,
  paymentRequests,
  onWalletUpdated,
  onAgentPassesChanged,
  onRequestsChanged,
}: EarnViewProps) {
  // Swap USDC <-> USDG
  const [swapFrom, setSwapFrom] = useState<StablecoinAsset>("USDC");
  const [swapNgn, setSwapNgn] = useState("10000");
  const [swapping, setSwapping] = useState(false);

  // Agent Pass create & test spend
  const [agentName, setAgentName] = useState("");
  const [agentLimitNgn, setAgentLimitNgn] = useState("25000");
  const [creatingPass, setCreatingPass] = useState(false);
  const [testingPassId, setTestingPassId] = useState<string | null>(null);

  // Payment Request create
  const [reqAmountNgn, setReqAmountNgn] = useState("8000");
  const [reqNote, setReqNote] = useState("");
  const [creatingReq, setCreatingReq] = useState(false);
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const totalNgn =
    assetToNgn(wallet.balances.USDC ?? 0, rate, "USDC") +
    assetToNgn(wallet.balances.USDG ?? 0, rate, "USDG");
  const totalUsd = (wallet.balances.USDC ?? 0) + (wallet.balances.USDG ?? 0);
  const annualYieldNgn = totalNgn * (wallet.yieldApyPct / 100);

  async function handleSwap(e: React.FormEvent) {
    e.preventDefault();
    setSwapping(true);
    setFeedbackError(null);
    try {
      const res = await apiFetch("/api/wallet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "swap",
          handle: wallet.handle,
          asset: swapFrom,
          amountNgn: Number(swapNgn),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedbackError(data.error ?? "Swap failed.");
        return;
      }
      if (data.wallet) {
        onWalletUpdated(data.order ?? null, data.wallet);
      }
    } finally {
      setSwapping(false);
    }
  }

  async function handleCreateAgentPass(e: React.FormEvent) {
    e.preventDefault();
    if (!agentName.trim()) return;
    setCreatingPass(true);
    setFeedbackError(null);
    try {
      const res = await apiFetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          name: agentName.trim(),
          asset: "USDC",
          dailyLimitNgn: Number(agentLimitNgn),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedbackError(data.error ?? "Could not issue Agent Pass.");
        return;
      }
      if (data.agentPasses) {
        onAgentPassesChanged(data.agentPasses);
        setAgentName("");
      }
    } finally {
      setCreatingPass(false);
    }
  }

  async function handleToggleAgent(id: string) {
    setFeedbackError(null);
    const res = await apiFetch("/api/agents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "revoke", id }),
    });
    const data = await res.json();
    if (res.ok && data.agentPasses) {
      onAgentPassesChanged(data.agentPasses);
    }
  }

  async function handleTestAgentSpend(pass: AgentPass) {
    setTestingPassId(pass.id);
    setFeedbackError(null);
    try {
      const res = await apiFetch("/api/wallet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "agent_spend",
          handle: wallet.handle,
          agentPassId: pass.id,
          amountNgn: 1500,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedbackError(data.error ?? "Agent spend blocked.");
        return;
      }
      if (data.wallet) onWalletUpdated(data.order ?? null, data.wallet);
      if (data.agentPasses) onAgentPassesChanged(data.agentPasses);
    } finally {
      setTestingPassId(null);
    }
  }

  async function handleCreateRequest(e: React.FormEvent) {
    e.preventDefault();
    setCreatingReq(true);
    setFeedbackError(null);
    try {
      const res = await apiFetch("/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromHandle: wallet.handle,
          amountNgn: Number(reqAmountNgn),
          asset: "USDC",
          note: reqNote || "Requested via @gbam.sol",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedbackError(data.error ?? "Unable to create payment request.");
        return;
      }
      if (data.paymentRequests) {
        onRequestsChanged(data.paymentRequests);
        setReqNote("");
      }
    } finally {
      setCreatingReq(false);
    }
  }

  async function handlePayRequest(requestId: string) {
    setSettlingId(requestId);
    setFeedbackError(null);
    try {
      const res = await apiFetch("/api/wallet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "pay_request",
          handle: wallet.handle,
          requestId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedbackError(data.error ?? "Unable to settle payment request.");
        return;
      }
      if (data.wallet) {
        onWalletUpdated(data.order ?? null, data.wallet);
        if (data.paymentRequests) onRequestsChanged(data.paymentRequests);
      }
    } finally {
      setSettlingId(null);
    }
  }

  return (
    <div className="max-w-[960px] mx-auto space-y-8">
      <div>
        <h1 className="text-[32px] sm:text-[36px] font-normal tracking-[-0.03em] text-ink">
          Earn, Agent Passes &amp; Requests
        </h1>
        <p className="text-sm sm:text-base text-ash-gray mt-1">
          Rebalance between USDC and USDG, monitor idle yield, and manage on-chain Agent Pass spend limits.
        </p>
      </div>

      {feedbackError && (
        <div className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {feedbackError}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Yield Preview */}
        <section className="card-elevated rounded-[24px] p-6 sm:p-8 space-y-5">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs text-ash-gray">Idle balance yield (Preview)</p>
              <h2 className="text-3xl font-normal tracking-[-0.03em] text-ink mt-1 tabular-nums">
                {wallet.yieldApyPct.toFixed(2)}% APY
              </h2>
            </div>
            <Shield className="h-5 w-5 text-deep-verdant" />
          </div>

          <p className="text-sm text-ash-gray leading-relaxed">
            Your combined {totalUsd.toFixed(2)} USDC + USDG earns an estimated{" "}
            <span className="text-ink font-medium tabular-nums">
              {formatNgn(annualYieldNgn)}/year
            </span>{" "}
            while remaining spendable anytime in ₦.
          </p>

          <div className="rounded-2xl bg-subtle/70 p-4 text-xs text-ash-gray space-y-1">
            <div className="flex justify-between">
              <span>USDC</span>
              <span className="font-mono text-ink">{(wallet.balances.USDC ?? 0).toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span>USDG</span>
              <span className="font-mono text-ink">{(wallet.balances.USDG ?? 0).toFixed(2)}</span>
            </div>
          </div>
        </section>

        {/* Multi-stablecoin swap (Jupiter) */}
        <form onSubmit={handleSwap} className="card-elevated rounded-[24px] p-6 sm:p-8 space-y-5">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs text-ash-gray">Jupiter Liquidity · ₦0 network fee</p>
              <h2 className="text-xl font-normal tracking-[-0.02em] text-ink mt-1">
                Swap {swapFrom} → {swapFrom === "USDC" ? "USDG" : "USDC"}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setSwapFrom((s) => (s === "USDC" ? "USDG" : "USDC"))}
              aria-label="Flip stablecoin direction"
              className="h-10 w-10 rounded-full bg-subtle flex items-center justify-center text-ink hover:opacity-80 cursor-pointer"
            >
              <ArrowLeftRight className="h-4 w-4" />
            </button>
          </div>

          <div>
            <label className="block text-xs text-ash-gray mb-1.5">Amount to convert (₦ value)</label>
            <input
              type="number"
              min={100}
              step="500"
              value={swapNgn}
              onChange={(e) => setSwapNgn(e.target.value)}
              className="w-full min-h-[48px] rounded-2xl bg-canvas border border-border px-4 text-lg tabular-nums text-ink focus:outline-none focus:border-electric-iris"
            />
          </div>

          <button
            type="submit"
            disabled={swapping}
            className="w-full min-h-[46px] rounded-full bg-ink text-canvas text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
          >
            {swapping && <Loader2 className="h-4 w-4 animate-spin" />}
            Convert {swapFrom} to {swapFrom === "USDC" ? "USDG" : "USDC"}
          </button>
        </form>
      </div>

      {/* Agent Passes + Payment Requests */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Agent Passes */}
        <section className="card-elevated rounded-[24px] p-6 sm:p-8 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-normal tracking-[-0.02em] text-ink">
                Agent Passes
              </h2>
              <p className="text-xs text-ash-gray mt-1">
                Daily spend limits for AI agents, revocable anytime.
              </p>
            </div>
            <Bot className="h-5 w-5 text-electric-iris shrink-0" />
          </div>

          <div className="divide-y divide-border border-t border-b border-border">
            {agentPasses.map((pass) => {
              const spentNgn = Math.round(pass.spentTodayUsdc * getAssetRateNgn(rate, pass.asset));
              const pct = Math.min(100, Math.round((spentNgn / pass.dailyLimitNgn) * 100));
              return (
                <div key={pass.id} className="py-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink truncate">{pass.name}</p>
                      <p className="text-xs text-ash-gray mt-0.5 tabular-nums">
                        {formatNgn(spentNgn)} / {formatNgn(pass.dailyLimitNgn)} today ·{" "}
                        {pass.status === "active" ? "Active" : "Revoked"}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleTestAgentSpend(pass)}
                        disabled={testingPassId === pass.id}
                        title="Run ₦1,500 test spend against daily cap"
                        className="min-h-[32px] px-2.5 rounded-full bg-subtle text-ink text-[11px] font-medium inline-flex items-center gap-1 hover:opacity-80 cursor-pointer"
                      >
                        <Play className="h-3 w-3" />
                        ₦1.5k
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleAgent(pass.id)}
                        className={`min-h-[32px] px-3 rounded-full text-xs font-medium cursor-pointer ${
                          pass.status === "active"
                            ? "bg-subtle text-ink hover:opacity-80"
                            : "bg-electric-iris text-white"
                        }`}
                      >
                        {pass.status === "active" ? "Revoke" : "Restore"}
                      </button>
                    </div>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-subtle overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        pass.status === "active" ? "bg-electric-iris" : "bg-ash-gray"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <form onSubmit={handleCreateAgentPass} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              placeholder="Agent name (e.g. Bills Bot)"
              value={agentName}
              onChange={(e) => setAgentName(e.target.value)}
              className="flex-1 min-h-[42px] rounded-2xl bg-canvas border border-border px-3.5 text-sm text-ink placeholder:text-silver-mist"
            />
            <input
              type="number"
              min={500}
              value={agentLimitNgn}
              onChange={(e) => setAgentLimitNgn(e.target.value)}
              className="w-full sm:w-28 min-h-[42px] rounded-2xl bg-canvas border border-border px-3 text-sm tabular-nums text-ink"
            />
            <button
              type="submit"
              disabled={!agentName.trim() || creatingPass}
              className="min-h-[42px] px-4 rounded-full bg-ink text-canvas text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Issue pass
            </button>
          </form>
        </section>

        {/* Payment Requests */}
        <section className="card-elevated rounded-[24px] p-6 sm:p-8 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-normal tracking-[-0.02em] text-ink">
                Payment Requests
              </h2>
              <p className="text-xs text-ash-gray mt-1">
                Request or settle payments across @gbam.sol handles.
              </p>
            </div>
            <Send className="h-5 w-5 text-ash-gray shrink-0" />
          </div>

          <div className="divide-y divide-border border-t border-b border-border">
            {paymentRequests.map((reqItem) => (
              <div key={reqItem.id} className="py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink truncate">
                    {reqItem.fromHandle} · {formatNgn(reqItem.amountNgn)}
                  </p>
                  <p className="text-xs text-ash-gray truncate mt-0.5">
                    {reqItem.note} · {relativeTime(reqItem.createdAt)}
                  </p>
                </div>
                {reqItem.status === "paid" ? (
                  <span className="inline-flex items-center gap-1 text-xs text-deep-verdant shrink-0">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Paid
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handlePayRequest(reqItem.id)}
                    disabled={settlingId === reqItem.id}
                    className="min-h-[34px] px-3.5 rounded-full bg-ink text-canvas text-xs font-medium cursor-pointer shrink-0"
                  >
                    {settlingId === reqItem.id ? "Paying..." : "Pay now"}
                  </button>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={handleCreateRequest} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="number"
              min={100}
              value={reqAmountNgn}
              onChange={(e) => setReqAmountNgn(e.target.value)}
              className="w-full sm:w-28 min-h-[42px] rounded-2xl bg-canvas border border-border px-3 text-sm tabular-nums text-ink"
            />
            <input
              type="text"
              placeholder="Note (e.g. Lunch split)"
              value={reqNote}
              onChange={(e) => setReqNote(e.target.value)}
              className="flex-1 min-h-[42px] rounded-2xl bg-canvas border border-border px-3.5 text-sm text-ink placeholder:text-silver-mist"
            />
            <button
              type="submit"
              disabled={creatingReq}
              className="min-h-[42px] px-4 rounded-full bg-ink text-canvas text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              Request
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
