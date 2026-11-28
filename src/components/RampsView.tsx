"use client";
import { apiFetch } from "@/lib/api-fetch";
import { getAssetRateNgn } from "@/lib/rate";

import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Box,
  Check,
  ChevronRight,
  Copy,
  Globe,
  Loader2,
  QrCode,
  RefreshCw,
  Wallet,
  X,
} from "lucide-react";
import { formatNgn, shortAddress } from "@/lib/formatters";
import { PAYSTACK_MAX_DEPOSIT_NGN, PAYSTACK_MIN_DEPOSIT_NGN } from "@/lib/paystack-limits";
import type { OrderRecord, RateInfo, StablecoinAsset, WalletProfile } from "@/lib/types";

interface RampsViewProps {
  wallet: WalletProfile;
  rate: RateInfo;
  onShowQr: () => void;
  onOpenWalletModal: () => void;
  onComplete: (order: OrderRecord, updatedWallet: WalletProfile) => void;
}

type RampActionKind =
  | null
  | "ngn-deposit"
  | "crosschain-deposit"
  | "ngn-cashout"
  | "nqr-pay"
  | "crosschain-cashout";

type PaystackPayment = { reference: string; status: string; mode: "test" | "live"; displayText?: string; bank?: string; accountNumber?: string; accountName?: string; expiresAt?: string };

function NigeriaEmblem() {
  return (
    <div
      className="h-11 w-11 rounded-full overflow-hidden flex shrink-0 border border-border"
      aria-hidden="true"
    >
      <div className="w-1/3 h-full bg-[#15846e]" />
      <div className="w-1/3 h-full bg-white" />
      <div className="w-1/3 h-full bg-[#15846e]" />
    </div>
  );
}

export function RampsView({
  wallet,
  rate,
  onShowQr,
  onOpenWalletModal,
  onComplete,
}: RampsViewProps) {
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [activeSheet, setActiveSheet] = useState<RampActionKind>(null);
  const [asset, setAsset] = useState<StablecoinAsset>("USDC");
  const [amountInput, setAmountInput] = useState("25000");
  const [sourceChain, setSourceChain] = useState("Base");
  const [bankName, setBankName] = useState("GTBank");
  const [accountNumber, setAccountNumber] = useState("0149281740");
  const [nqrCode, setNqrCode] = useState("NQR-LAGOS-SUPERMART-042");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paystackPayment, setPaystackPayment] = useState<PaystackPayment | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<string | null>(null);

  async function copyAddr() {
    try {
      await navigator.clipboard.writeText(wallet.address);
      setCopiedAddr(true);
      setTimeout(() => setCopiedAddr(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  function openSheet(kind: RampActionKind) {
    setError(null);
    setPaystackPayment(null);
    setPaymentStatus(null);
    setAmountInput("25000");
    setActiveSheet(kind);
  }

  useEffect(() => {
    if (!paystackPayment || paymentStatus === "success" || paymentStatus === "failed") return;
    let active = true;
    const poll = async () => {
      try {
        const response = await apiFetch(`/api/paystack/deposits?reference=${encodeURIComponent(paystackPayment.reference)}`);
        const data = await response.json();
        if (active && response.ok) {
          setPaymentStatus(data.status);
          if (data.status === "success" && data.order && data.wallet) onComplete(data.order, data.wallet);
        }
      } catch { /* Manual refresh remains available. */ }
    };
    const interval = window.setInterval(poll, 10_000);
    return () => { active = false; window.clearInterval(interval); };
  }, [paystackPayment, paymentStatus, onComplete]);

  const parsedNgn = Number(amountInput);
  const isPaystackDeposit = activeSheet === "ngn-deposit";
  const validNgn = Number.isFinite(parsedNgn) && parsedNgn >= (isPaystackDeposit ? PAYSTACK_MIN_DEPOSIT_NGN : 100) && (!isPaystackDeposit || parsedNgn <= PAYSTACK_MAX_DEPOSIT_NGN);
  const isCashout =
    activeSheet === "ngn-cashout" ||
    activeSheet === "nqr-pay" ||
    activeSheet === "crosschain-cashout";

  const quotedAmount = validNgn
    ? Number(
        (parsedNgn / getAssetRateNgn(rate, asset, isCashout)).toFixed(4)
      )
    : 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!validNgn || !activeSheet) return;
    setSubmitting(true);
    setError(null);

    try {
      if (activeSheet === "ngn-deposit") {
        const res = await apiFetch("/api/paystack/deposits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ amountNgn: parsedNgn, asset }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Unable to create Paystack transfer.");
        setPaystackPayment({ ...data.payment, mode: data.mode });
        setPaymentStatus(data.payment.status);
        return;
      }
      let routeLabel = "Nigerian Bank Transfer (Demo)";
      if (activeSheet === "crosschain-deposit") {
        routeLabel =
          asset === "USDC"
            ? `Circle CCTP from ${sourceChain}`
            : `NEAR Intents (${asset}) from ${sourceChain}`;
      } else if (activeSheet === "ngn-cashout") {
        routeLabel = "Nigerian Bank NIP (Licensed Partner Sandbox)";
      } else if (activeSheet === "nqr-pay") {
        routeLabel = `NQR Merchant Payment (${nqrCode})`;
      } else if (activeSheet === "crosschain-cashout") {
        routeLabel =
          asset === "USDC"
            ? `Circle CCTP to ${sourceChain}`
            : `NEAR Intents to ${sourceChain}`;
      }

      const res = await apiFetch("/api/wallet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: isCashout ? "cashout" : "onramp",
          handle: wallet.handle,
          asset,
          amountNgn: parsedNgn,
          bankName: activeSheet === "ngn-cashout" ? bankName : undefined,
          accountNumber: activeSheet === "ngn-cashout" ? accountNumber : undefined,
          routeLabel,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Unable to process request.");
      onComplete(data.order, data.wallet);
      setActiveSheet(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-[960px] mx-auto space-y-10">
      <div>
        <h1 className="text-[32px] sm:text-[36px] font-normal tracking-[-0.03em] text-ink">
          Add money &amp; cash out
        </h1>
        <p className="text-sm sm:text-base text-ash-gray mt-1.5">
          Pay in naira by bank transfer or bring in dollars from any wallet, and cash out at a live rate.
        </p>
      </div>

      {/* Add money section */}
      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-normal tracking-[-0.02em] text-ink">Add money</h2>
          <p className="text-sm text-ash-gray mt-0.5">
            It arrives as USDC or USDG in your balance. Network &amp; ATA rent sponsored by Kora.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Card 1: Naira bank transfer */}
          <button
            type="button"
            onClick={() => openSheet("ngn-deposit")}
            className="card-elevated rounded-[24px] p-6 text-left flex flex-col justify-between gap-6 hover:opacity-95 transition-opacity cursor-pointer"
          >
            <div className="flex items-start justify-between">
              <NigeriaEmblem />
              <ChevronRight className="h-4 w-4 text-silver-mist" />
            </div>
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-base font-medium text-ink">Naira bank transfer</p>
                <p className="text-xs text-ash-gray mt-1">Pay from any Nigerian bank</p>
              </div>
              <div className="text-right shrink-0 tabular-nums">
                <p className="text-sm font-medium text-ink">
                  ₦{Math.round(rate.midRateNgn).toLocaleString("en-NG")}
                </p>
                <p className="text-[11px] text-ash-gray">per $1</p>
              </div>
            </div>
          </button>

          {/* Card 2: Deposit from another chain */}
          <button
            type="button"
            onClick={() => openSheet("crosschain-deposit")}
            className="card-elevated rounded-[24px] p-6 text-left flex flex-col justify-between gap-6 hover:opacity-95 transition-opacity cursor-pointer"
          >
            <div className="flex items-start justify-between">
              <div className="h-11 w-11 rounded-full bg-subtle flex items-center justify-center">
                <Box className="h-5 w-5 text-ink" />
              </div>
              <ChevronRight className="h-4 w-4 text-silver-mist" />
            </div>
            <div>
              <p className="text-base font-medium text-ink">Deposit from another chain</p>
              <p className="text-xs text-ash-gray mt-1">
                USDC via CCTP, or USDT/ETH via NEAR Intents on Base, Arbitrum &amp; more
              </p>
            </div>
          </button>

          {/* Card 3: Connect a wallet */}
          <button
            type="button"
            onClick={onOpenWalletModal}
            className="card-elevated rounded-[24px] p-6 text-left flex flex-col justify-between gap-6 hover:opacity-95 transition-opacity cursor-pointer"
          >
            <div className="flex items-start justify-between">
              <div className="h-11 w-11 rounded-full bg-subtle flex items-center justify-center">
                <RefreshCw className="h-5 w-5 text-ink" />
              </div>
              <ArrowUpRight className="h-4 w-4 text-silver-mist" />
            </div>
            <div>
              <p className="text-base font-medium text-ink">Login &amp; signing account</p>
              <p className="text-xs text-ash-gray mt-1">
                Manage your Google or Apple embedded wallet session
              </p>
            </div>
          </button>
        </div>

        {/* Card 4: Solana wallet or exchange (exact Screenshot 2 card) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="card-elevated rounded-[24px] p-6 flex flex-col justify-between gap-5">
            <div className="flex items-start justify-between gap-3">
              <div className="h-11 w-11 rounded-full bg-subtle flex items-center justify-center shrink-0">
                <Wallet className="h-5 w-5 text-ink" />
              </div>
              <div className="text-right">
                <p className="text-xs font-medium text-ink">{wallet.handle}</p>
                <p className="text-xs font-mono text-ash-gray mt-0.5">
                  {shortAddress(wallet.address, 5)}
                </p>
              </div>
            </div>

            <div>
              <p className="text-base font-medium text-ink">Solana wallet or exchange</p>
              <p className="text-xs text-ash-gray mt-1">
                Send USDC or USDG to your address
              </p>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={copyAddr}
                className="flex-1 min-h-[40px] px-3 rounded-full bg-subtle text-xs font-medium text-ink inline-flex items-center justify-center gap-1.5 hover:opacity-85 transition-opacity cursor-pointer whitespace-nowrap"
              >
                {copiedAddr ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-deep-verdant" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-ash-gray" />
                    Copy address
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onShowQr}
                className="flex-1 min-h-[40px] px-3 rounded-full bg-ink text-canvas text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
              >
                <QrCode className="h-3.5 w-3.5" />
                Show QR
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Cash out section */}
      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-normal tracking-[-0.02em] text-ink">Cash out</h2>
          <p className="text-sm text-ash-gray mt-0.5">
            Send your dollars to a bank account, NQR merchant, or another chain.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => openSheet("ngn-cashout")}
            className="card-elevated rounded-[24px] p-6 text-left flex flex-col justify-between gap-6 hover:opacity-95 transition-opacity cursor-pointer"
          >
            <div className="flex items-start justify-between">
              <NigeriaEmblem />
              <ChevronRight className="h-4 w-4 text-silver-mist" />
            </div>
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-base font-medium text-ink">Nigerian bank account</p>
                <p className="text-xs text-ash-gray mt-1">Instant NIP payout (Sandbox)</p>
              </div>
              <div className="text-right shrink-0 tabular-nums">
                <p className="text-sm font-medium text-ink">
                  ₦{Math.round(rate.effectiveRateNgn).toLocaleString("en-NG")}
                </p>
                <p className="text-[11px] text-ash-gray">per $1</p>
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => openSheet("nqr-pay")}
            className="card-elevated rounded-[24px] p-6 text-left flex flex-col justify-between gap-6 hover:opacity-95 transition-opacity cursor-pointer"
          >
            <div className="flex items-start justify-between">
              <div className="h-11 w-11 rounded-full bg-subtle flex items-center justify-center">
                <QrCode className="h-5 w-5 text-ink" />
              </div>
              <ChevronRight className="h-4 w-4 text-silver-mist" />
            </div>
            <div>
              <p className="text-base font-medium text-ink">Scan or pay NQR</p>
              <p className="text-xs text-ash-gray mt-1">
                Pay Nigerian merchants via NQR directly from your USDC/USDG balance
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => openSheet("crosschain-cashout")}
            className="card-elevated rounded-[24px] p-6 text-left flex flex-col justify-between gap-6 hover:opacity-95 transition-opacity cursor-pointer"
          >
            <div className="flex items-start justify-between">
              <div className="h-11 w-11 rounded-full bg-subtle flex items-center justify-center">
                <Globe className="h-5 w-5 text-ink" />
              </div>
              <ChevronRight className="h-4 w-4 text-silver-mist" />
            </div>
            <div>
              <p className="text-base font-medium text-ink">Another country / chain</p>
              <p className="text-xs text-ash-gray mt-1">
                Bridge USDC via CCTP or USDG via NEAR Intents
              </p>
            </div>
          </button>
        </div>
      </section>

      {/* Interactive Ramp Action Modal */}
      {activeSheet && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSubmit}
            className="w-full sm:max-w-md rounded-t-[24px] sm:rounded-[24px] bg-surface p-6 sm:p-8 space-y-5 border border-border"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs text-saffron-text font-medium">
                  {activeSheet === "ngn-deposit"
                    ? paystackPayment
                      ? `Paystack ${paystackPayment.mode} · temporary transfer account`
                      : "Paystack bank transfer · temporary account"
                    : isCashout
                      ? "Locked FX · ₦0 network fee (Kora)"
                      : "Demo flow · settlement not connected"}
                </p>
                <h3 className="text-xl font-normal tracking-[-0.02em] text-ink mt-1">
                  {activeSheet === "ngn-deposit" && "Naira bank transfer"}
                  {activeSheet === "crosschain-deposit" && "Deposit from another chain"}
                  {activeSheet === "ngn-cashout" && "Cash out to Nigerian bank"}
                  {activeSheet === "nqr-pay" && "Pay NQR merchant"}
                  {activeSheet === "crosschain-cashout" && "Send to another chain"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveSheet(null)}
                aria-label="Close dialog"
                className="min-h-[44px] min-w-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-full text-ash-gray hover:text-ink cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Asset selector */}
            <div className="grid grid-cols-2 gap-2.5">
              {(["USDC", "USDG"] as const).map((coin) => (
                <button
                  key={coin}
                  type="button"
                  onClick={() => setAsset(coin)}
                  className={`min-h-[44px] px-4 rounded-2xl border text-left cursor-pointer flex items-center justify-between ${
                    asset === coin
                      ? "border-electric-iris bg-electric-iris/5"
                      : "border-border bg-canvas"
                  }`}
                >
                  <span className="text-sm font-medium text-ink">{coin}</span>
                  <span className="text-xs font-mono text-ash-gray">
                    {(wallet.balances[coin] ?? 0).toFixed(2)}
                  </span>
                </button>
              ))}
            </div>

            {activeSheet === "ngn-deposit" && paystackPayment && (
              <div className="rounded-2xl bg-subtle/70 p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between"><span className="text-ash-gray">Paystack temporary transfer account</span><span className="text-deep-verdant font-medium">{paystackPayment.bank ?? "Bank transfer"}</span></div>
                {paystackPayment.accountNumber && <div className="flex items-center justify-between gap-2"><div><p className="font-mono text-sm font-medium text-ink">{paystackPayment.accountNumber}</p><p className="text-[11px] text-ash-gray">{paystackPayment.accountName}</p></div><button type="button" onClick={() => navigator.clipboard?.writeText(paystackPayment.accountNumber!).catch(() => {})} className="min-h-[32px] px-3 rounded-full bg-surface border border-border text-xs font-medium text-ink">Copy account</button></div>}
                {paystackPayment.displayText && <p className="text-ash-gray">{paystackPayment.displayText}</p>}
                <p className="text-ash-gray">Reference: <span className="font-mono">{paystackPayment.reference}</span></p>
                {paystackPayment.expiresAt && <p className="text-ash-gray">Expires {new Date(paystackPayment.expiresAt).toLocaleString()}</p>}
                <div className="flex items-center justify-between gap-2 pt-1"><p aria-live="polite" className="text-ink">{paymentStatus === "success" ? `Payment received · ${asset} delivered on Solana` : paymentStatus === "treasury_pending" ? "Payment received · treasury delivery is retrying" : paymentStatus === "failed" ? "Paystack transfer failed" : `Payment status: ${paymentStatus ?? "pending"}`}</p>{paymentStatus !== "success" && <button type="button" onClick={async () => { try { const r = await apiFetch(`/api/paystack/deposits?reference=${encodeURIComponent(paystackPayment.reference)}`); const d = await r.json(); if (!r.ok) throw new Error(d.error); setPaymentStatus(d.status); if (d.status === "success" && d.order && d.wallet) onComplete(d.order, d.wallet); } catch (e) { setError(e instanceof Error ? e.message : "Status refresh failed."); } }} className="min-h-[32px] px-3 rounded-full bg-surface border border-border text-xs">Refresh</button>}</div>
              </div>
            )}

            {(activeSheet === "crosschain-deposit" || activeSheet === "crosschain-cashout") && (
              <div>
                <label className="block text-xs text-ash-gray mb-1.5">Network</label>
                <div className="grid grid-cols-4 gap-2">
                  {["Base", "Arbitrum", "Optimism", "Ethereum"].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setSourceChain(c)}
                      className={`min-h-[36px] rounded-full text-xs font-medium cursor-pointer ${
                        sourceChain === c ? "bg-ink text-canvas" : "bg-subtle text-ash-gray"
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeSheet === "ngn-cashout" && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-ash-gray mb-1">Bank</label>
                  <select
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    className="w-full min-h-[44px] rounded-2xl bg-canvas border border-border px-3 text-sm text-ink"
                  >
                    {["GTBank", "Access Bank", "Zenith Bank", "Kuda", "OPay"].map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-ash-gray mb-1">NUBAN</label>
                  <input
                    type="text"
                    maxLength={10}
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    className="w-full min-h-[44px] rounded-2xl bg-canvas border border-border px-3 text-sm font-mono text-ink"
                  />
                </div>
              </div>
            )}

            {activeSheet === "nqr-pay" && (
              <div className="space-y-2.5">
                <label className="block text-xs text-ash-gray">Merchant NQR code</label>
                <input
                  type="text"
                  value={nqrCode}
                  onChange={(e) => setNqrCode(e.target.value)}
                  className="w-full min-h-[44px] rounded-2xl bg-canvas border border-border px-4 text-sm font-mono text-ink"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { code: "NQR-SARO-LEKKI-01", label: "Saro Coffee Lekki" },
                    { code: "NQR-JENDOL-MART-08", label: "Jendol Superstores" },
                    { code: "NQR-TOTAL-IKOYI-12", label: "TotalEnergies Ikoyi" },
                  ].map((m) => (
                    <button
                      key={m.code}
                      type="button"
                      onClick={() => setNqrCode(m.code)}
                      className={`min-h-[30px] px-2.5 rounded-full text-[11px] font-medium cursor-pointer ${
                        nqrCode === m.code ? "bg-ink text-canvas" : "bg-subtle text-ash-gray"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="block text-sm text-ash-gray mb-1.5">Amount (₦)</label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-base text-ash-gray">
                  ₦
                </span>
                <input
                  type="number"
                  min={isPaystackDeposit ? PAYSTACK_MIN_DEPOSIT_NGN : 100}
                  max={isPaystackDeposit ? PAYSTACK_MAX_DEPOSIT_NGN : undefined}
                  step="500"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="w-full min-h-[48px] rounded-2xl bg-canvas border border-border pl-9 pr-4 text-lg tabular-nums text-ink focus:outline-none focus:border-electric-iris"
                />
              </div>
              {isPaystackDeposit && (
                <p className="mt-1.5 text-[11px] text-ash-gray">
                  Paystack transfer range: {formatNgn(PAYSTACK_MIN_DEPOSIT_NGN)}–{formatNgn(PAYSTACK_MAX_DEPOSIT_NGN)} per payment.
                </p>
              )}
            </div>

            <div className="rounded-2xl bg-subtle/70 p-4 space-y-1 text-xs tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-ash-gray">{isCashout ? "You spend" : "You receive"}</span>
                <span className="text-ink font-medium">
                  {quotedAmount.toFixed(4)} {asset}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-ash-gray">Rate vs mid-market</span>
                <span className="text-ink">
                  1 {asset} ≈ ₦{getAssetRateNgn(rate, asset, isCashout).toLocaleString("en-NG")} (USD/NGN mid: ₦
                  {rate.midRateNgn.toLocaleString("en-NG")})
                </span>
              </div>
            </div>

            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

            {!paystackPayment && <button
              type="submit"
              disabled={!validNgn || submitting}
              className="w-full min-h-[48px] rounded-full bg-ink text-canvas disabled:opacity-45 text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isCashout ? `Confirm ${validNgn ? formatNgn(parsedNgn) : ""}` : `Deposit ${validNgn ? formatNgn(parsedNgn) : ""}`}
            </button>}
          </form>
        </div>
      )}
    </div>
  );
}
