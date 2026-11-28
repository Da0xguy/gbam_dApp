"use client";
import { apiFetch } from "@/lib/api-fetch";
import { getAssetRateNgn } from "@/lib/rate";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Wifi,
  Zap,
} from "lucide-react";
import {
  detectNigerianCarrier,
  formatNgn,
  shortAddress,
} from "@/lib/formatters";
import { CopyButton } from "./CopyButton";
import type {
  BillCategory,
  CarrierCode,
  OrderRecord,
  RateInfo,
  StablecoinAsset,
  WalletProfile,
} from "@/lib/types";

interface AirtimePanelProps {
  wallet: WalletProfile;
  rate: RateInfo;
  onOrderUpdated: (order: OrderRecord, updatedWallet?: WalletProfile) => void;
}

const CARRIERS: CarrierCode[] = ["MTN", "AIRTEL", "GLO", "9MOBILE"];
const AIRTIME_PRESETS = [500, 1000, 2000, 5000];
const DATA_PLANS = [
  { label: "1.5GB · 30 days", amountNgn: 1000 },
  { label: "3.2GB · 30 days", amountNgn: 2000 },
  { label: "11GB · 30 days", amountNgn: 5000 },
];
const DISCOS = ["EKEDC Prepaid", "IKEDC Prepaid", "AEDC Prepaid", "IBEDC Prepaid"];
const BILL_FULFILLMENT_AVAILABLE = false;

export function AirtimePanel({
  wallet,
  rate,
  onOrderUpdated,
}: AirtimePanelProps) {
  const [billCategory, setBillCategory] = useState<BillCategory>("airtime");
  const [asset, setAsset] = useState<StablecoinAsset>("USDC");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [carrier, setCarrier] = useState<CarrierCode>("MTN");
  const [carrierManuallySet, setCarrierManuallySet] = useState(false);
  const [dataPlanLabel, setDataPlanLabel] = useState("");
  const [disco, setDisco] = useState("");
  const [meterNumber, setMeterNumber] = useState("");
  const [amountInput, setAmountInput] = useState("");

  const [stepState, setStepState] = useState<"form" | "paying" | "vending" | "done">("form");
  const [activeOrder, setActiveOrder] = useState<OrderRecord | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [refunding, setRefunding] = useState(false);

  useEffect(() => {
    if (carrierManuallySet) return;
    const detected = detectNigerianCarrier(phoneNumber);
    if (detected) {
      setCarrier(detected);
    }
  }, [phoneNumber, carrierManuallySet]);

  const parsedNgn = Number(amountInput);
  const validNgn = Number.isFinite(parsedNgn) && parsedNgn >= 50 && parsedNgn <= 500000;
  const quotedAmount = validNgn
    ? Number((parsedNgn / getAssetRateNgn(rate, asset, true)).toFixed(4))
    : 0;
  const availableAsset = wallet.balances[asset] ?? 0;
  const insufficientBalance = quotedAmount > availableAsset;
  const digitsCount = phoneNumber.replace(/\D/g, "").length;
  const validPhone = digitsCount === 11 || digitsCount === 13;
  const validMeter = meterNumber.replace(/\D/g, "").length >= 8;
  const canPay =
    BILL_FULFILLMENT_AVAILABLE &&
    validNgn &&
    !insufficientBalance &&
    (billCategory === "electricity" ? validMeter : validPhone);

  async function handleBuyBill(e: React.FormEvent) {
    e.preventDefault();
    if (!canPay) return;

    setErrorMsg(null);
    setStepState("paying");

    try {
      const quoteRes = await apiFetch("/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountNgn: parsedNgn, type: "airtime", asset }),
      });
      const quoteData = await quoteRes.json();
      if (!quoteRes.ok) throw new Error(quoteData.error ?? "Failed to fetch quote.");

      const createRes = await apiFetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: billCategory,
          handle: wallet.handle,
          asset,
          amountNgn: parsedNgn,
          reference: quoteData.reference,
          carrier,
          phoneNumber,
          dataPlanLabel: billCategory === "data" ? dataPlanLabel : undefined,
          disco: billCategory === "electricity" ? disco : undefined,
          meterNumber: billCategory === "electricity" ? meterNumber : undefined,
        }),
      });
      const createData = await createRes.json();
      if (!createRes.ok) throw new Error(createData.error ?? "Failed to create bill order.");
      setActiveOrder(createData.order);

      const payRes = await apiFetch(`/api/orders/${createData.order.id}/pay`, {
        method: "POST",
      });
      const payData = await payRes.json();
      if (!payRes.ok) throw new Error(payData.error ?? "On-chain payment failed.");
      setActiveOrder(payData.order);
      onOrderUpdated(payData.order, payData.wallet);

      setStepState("vending");
      const vendRes = await apiFetch(`/api/orders/${createData.order.id}/vend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
      });
      const vendData = await vendRes.json();
      if (!vendRes.ok) throw new Error(vendData.error ?? "Paystack vend request failed.");

      setActiveOrder(vendData.order);
      onOrderUpdated(vendData.order, vendData.wallet);
      setStepState("done");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Bill payment failed.");
      setStepState("form");
    }
  }

  async function handleClaimRefund() {
    if (!activeOrder) return;
    setRefunding(true);
    setRefundError(null);
    try {
      const res = await apiFetch(`/api/orders/${activeOrder.id}/refund`, {
        method: "POST",
      });
      const data = await res.json();
      if (res.ok && data.order) {
        setActiveOrder(data.order);
        onOrderUpdated(data.order, data.wallet);
      } else {
        setRefundError(data.error ?? "Refund settlement is unavailable.");
      }
    } catch {
      setRefundError("Refund settlement is unavailable. Please try again later.");
    } finally {
      setRefunding(false);
    }
  }

  function resetFlow() {
    setStepState("form");
    setActiveOrder(null);
    setErrorMsg(null);
    setRefundError(null);
  }

  if (!BILL_FULFILLMENT_AVAILABLE) {
    return (
      <section className="card-elevated rounded-[24px] p-6 sm:p-8" aria-labelledby="bills-coming-soon">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-electric-iris/10 text-electric-iris">
            <Smartphone className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <span className="inline-flex rounded-full bg-subtle px-3 py-1 text-xs font-medium text-ash-gray">
              Coming soon
            </span>
            <h2 id="bills-coming-soon" className="mt-3 text-lg font-medium text-ink">
              Airtime &amp; Bills
            </h2>
            <p className="mt-1.5 text-sm leading-6 text-ash-gray">
              Pay for airtime, data, and utility bills from your USDC or USDG balance. This feature is not available yet, and no payment will be taken.
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (stepState !== "form" && activeOrder) {
    const isFailed = activeOrder.status === "failed_refund_needed";
    const isRefunded = activeOrder.status === "refunded";
    const isSuccess = activeOrder.status === "success";
    const isProcessing = stepState === "paying" || stepState === "vending";

    return (
      <div className="card-elevated min-w-0 rounded-[24px] p-4 sm:p-8 space-y-6">
        <div className="flex items-start gap-3">
          <div
            className={`h-11 w-11 rounded-full flex items-center justify-center shrink-0 ${
              isFailed
                ? "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400"
                : isRefunded
                  ? "bg-electric-iris/15 text-electric-iris"
                  : isSuccess
                    ? "bg-deep-verdant/15 text-deep-verdant"
                    : "bg-subtle text-electric-iris"
            }`}
          >
            {isProcessing ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : isFailed ? (
              <AlertTriangle className="h-5 w-5" />
            ) : isRefunded ? (
              <RotateCcw className="h-5 w-5" />
            ) : (
              <CheckCircle2 className="h-5 w-5" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-sm text-ash-gray">
              {isProcessing
                ? stepState === "paying"
                  ? `Confirming ${activeOrder.asset} on Solana (Kora sponsored)...`
                  : "Submitting bill fulfillment request..."
                : isFailed
                  ? "Bill fulfillment unavailable. A refund is required."
                  : isRefunded
                    ? `${activeOrder.asset} refunded to wallet`
                    : "Bill delivered"}
            </p>
            <h3 className="text-2xl font-normal tracking-[-0.03em] text-ink mt-0.5 tabular-nums">
              {formatNgn(activeOrder.amountNgn)}
            </h3>
            <p className="text-sm text-ash-gray mt-1">{activeOrder.counterparty}</p>
            {activeOrder.note && activeOrder.type === "electricity" && isSuccess && (
            <p className="mt-1 break-all text-xs font-mono text-deep-verdant">{activeOrder.note}</p>
            )}
          </div>
        </div>

        <div className="border-t border-border pt-4 space-y-2.5 text-sm">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <span className="min-w-0 text-ash-gray">1. Solana {activeOrder.asset} settled</span>
            <div className="flex min-w-0 items-center gap-1">
              <span title={activeOrder.solanaSignature} className="min-w-0 truncate font-mono text-xs text-ink">
                {activeOrder.solanaSignature ? shortAddress(activeOrder.solanaSignature, 6) : "Pending"}
              </span>
              {activeOrder.solanaSignature && <CopyButton value={activeOrder.solanaSignature} label="Solana transaction signature" />}
            </div>
          </div>
          <div className="flex min-w-0 items-start justify-between gap-2">
            <span className="shrink-0 text-ash-gray">2. Network fee</span>
            <span className="min-w-0 break-words text-right font-medium text-deep-verdant">₦0 · {activeOrder.relayer}</span>
          </div>
          <div className="flex min-w-0 items-center justify-between gap-2">
            <span className="shrink-0 text-ash-gray">3. Paystack ref</span>
            <div className="flex min-w-0 items-center gap-1">
              <span title={activeOrder.paystackReference ?? activeOrder.idempotencyKey} className="min-w-0 truncate font-mono text-xs text-ink">
                {isFailed ? "Failed · Refund required" : isRefunded ? "Reversed" : shortAddress(activeOrder.paystackReference ?? activeOrder.idempotencyKey, 7)}
              </span>
              {!isFailed && !isRefunded && <CopyButton value={activeOrder.paystackReference ?? activeOrder.idempotencyKey} label="payment reference" />}
            </div>
          </div>
          {activeOrder.merchantCommissionNgn ? (
            <div className="flex items-center justify-between">
              <span className="text-ash-gray">Merchant commission (1.5%)</span>
              <span className="break-words text-right text-deep-verdant tabular-nums">
                +{formatNgn(activeOrder.merchantCommissionNgn)}
              </span>
            </div>
          ) : null}
        </div>

        {isFailed && (
          <div className="space-y-3">
            <p className="break-words text-xs leading-relaxed text-red-700 dark:text-red-400">
              {activeOrder.failureReason}
            </p>
            {refundError && <p role="alert" className="text-xs text-red-700 dark:text-red-400">{refundError}</p>}
            <button
              type="button"
              onClick={handleClaimRefund}
              disabled={refunding}
              className="w-full min-h-[48px] rounded-full bg-electric-iris hover:bg-electric-iris-hover text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {refunding ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
              Request {activeOrder.amountUsdc.toFixed(4)} {activeOrder.asset} refund
            </button>
          </div>
        )}

        {(isSuccess || isRefunded) && (
          <button
            type="button"
            onClick={resetFlow}
            className="w-full min-h-[48px] rounded-full bg-ink text-canvas text-sm font-medium transition-opacity hover:opacity-90 cursor-pointer"
          >
            Pay another bill
          </button>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={handleBuyBill} className="card-elevated rounded-[24px] p-6 sm:p-8 space-y-6">
      {/* Category Switcher: Airtime / Data / Electricity */}
      <div className="inline-flex w-full p-1 rounded-full bg-subtle gap-1">
        {(
          [
            { id: "airtime", label: "Airtime", Icon: Smartphone },
            { id: "data", label: "Data", Icon: Wifi },
            { id: "electricity", label: "Electricity", Icon: Zap },
          ] as const
        ).map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setBillCategory(id);
            }}
            className={`flex-1 min-h-[38px] rounded-full text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              billCategory === id
                ? "bg-surface text-ink shadow-xs"
                : "text-ash-gray hover:text-ink"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* Asset selector */}
      <div className="grid grid-cols-2 gap-2.5">
        {(["USDC", "USDG"] as const).map((coin) => (
          <button
            key={coin}
            type="button"
            onClick={() => setAsset(coin)}
            className={`min-h-[44px] px-4 rounded-2xl border text-left transition-colors cursor-pointer flex items-center justify-between ${
              asset === coin
                ? "border-electric-iris bg-electric-iris/5 text-ink"
                : "border-border bg-canvas text-ash-gray hover:text-ink"
            }`}
          >
            <span className="text-sm font-medium text-ink">{coin}</span>
            <span className="text-xs font-mono tabular-nums text-ash-gray">
              {(wallet.balances[coin] ?? 0).toFixed(2)}
            </span>
          </button>
        ))}
      </div>

      {billCategory === "electricity" ? (
        <div className="space-y-3">
          <div>
            <label htmlFor="disco-select" className="block text-sm text-ash-gray mb-1.5">
              Electricity provider
            </label>
            <select
              id="disco-select"
              value={disco}
              onChange={(e) => setDisco(e.target.value)}
              className="w-full min-h-[46px] rounded-2xl bg-canvas border border-border px-4 text-sm text-ink focus:outline-none focus:border-electric-iris"
            >
              <option value="" disabled>Select a provider</option>
              {DISCOS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="meter-num" className="block text-sm text-ash-gray mb-1.5">
              Prepaid meter number
            </label>
            <input
              id="meter-num"
              type="text"
              value={meterNumber}
              onChange={(e) => setMeterNumber(e.target.value)}
                className="w-full min-h-[48px] rounded-2xl bg-canvas border border-border px-4 text-base font-mono tabular-nums text-ink focus:outline-none focus:border-electric-iris"
            />
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          <label htmlFor="airtime-phone" className="block text-sm text-ash-gray">
            Nigerian phone number
          </label>
          <input
            id="airtime-phone"
            type="tel"
            value={phoneNumber}
            onChange={(e) => {
              setCarrierManuallySet(false);
              setPhoneNumber(e.target.value);
            }}
            placeholder="0803 412 8890"
            className="w-full min-h-[48px] rounded-2xl bg-canvas border border-border px-4 text-base tabular-nums text-ink placeholder:text-silver-mist focus:outline-none focus:border-electric-iris"
          />

          <div className="grid grid-cols-4 gap-2 pt-0.5">
            {CARRIERS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setCarrier(c);
                  setCarrierManuallySet(true);
                }}
                className={`min-h-[38px] rounded-full text-xs font-medium transition-colors cursor-pointer ${
                  carrier === c
                    ? "bg-ink text-canvas"
                    : "bg-subtle text-ash-gray hover:text-ink"
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          {billCategory === "data" && (
            <div className="grid grid-cols-3 gap-2 pt-1">
              {DATA_PLANS.map((plan) => (
                <button
                  key={plan.label}
                  type="button"
                  onClick={() => {
                    setDataPlanLabel(plan.label);
                    setAmountInput(String(plan.amountNgn));
                  }}
                  className={`p-2.5 rounded-2xl border text-left text-xs transition-colors cursor-pointer ${
                    dataPlanLabel === plan.label
                      ? "border-electric-iris bg-electric-iris/5 text-ink"
                      : "border-border bg-canvas text-ash-gray"
                  }`}
                >
                  <p className="font-medium text-ink">{plan.label}</p>
                  <p className="tabular-nums mt-0.5">₦{plan.amountNgn.toLocaleString("en-NG")}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="space-y-2.5">
        <label htmlFor="airtime-amount" className="block text-sm text-ash-gray">
          Amount (₦)
        </label>
        <div className="relative">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-lg text-ash-gray">
            ₦
          </span>
          <input
            id="airtime-amount"
            type="number"
            min={50}
            max={500000}
            step="50"
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            placeholder="Enter amount"
            className="w-full min-h-[52px] rounded-2xl bg-canvas border border-border pl-9 pr-4 text-xl font-normal tracking-[-0.02em] tabular-nums text-ink focus:outline-none focus:border-electric-iris"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {AIRTIME_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setAmountInput(String(preset))}
              className={`min-h-[34px] px-3 rounded-full text-xs tabular-nums transition-colors cursor-pointer ${
                Number(amountInput) === preset
                  ? "bg-ink text-canvas"
                  : "bg-subtle text-ash-gray hover:text-ink"
              }`}
            >
              ₦{preset.toLocaleString("en-NG")}
            </button>
          ))}
        </div>

        <div className="rounded-2xl bg-subtle/70 p-4 space-y-1.5 text-xs tabular-nums">
          <div className="flex items-center justify-between">
            <span className="text-ash-gray">You pay</span>
            <span className="text-ink font-medium">
              {quotedAmount.toFixed(4)} {asset}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-ash-gray">Locked rate vs mid-market</span>
            <span className="text-ink">
              1 {asset} ≈ ₦{getAssetRateNgn(rate, asset, true).toLocaleString("en-NG")} (USD/NGN mid: ₦
              {rate.midRateNgn.toLocaleString("en-NG")} · {rate.bufferPct}% spread)
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-ash-gray inline-flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5 text-deep-verdant" />
              Network fee
            </span>
            <span className="text-deep-verdant font-medium">₦0 · Sponsored by Kora</span>
          </div>
        </div>
      </div>

      {insufficientBalance && (
        <p className="text-xs text-red-600 dark:text-red-400">
          Insufficient {asset} balance. Available: {availableAsset.toFixed(4)} {asset}.
        </p>
      )}
      {errorMsg && <p className="text-xs text-red-600 dark:text-red-400">{errorMsg}</p>}
      <p className="text-xs text-ash-gray">Bill payments are unavailable until bill fulfillment is connected. No payment will be taken.</p>

      <button
        type="submit"
        disabled={!canPay}
        className="w-full min-h-[48px] rounded-full bg-ink text-canvas disabled:opacity-40 disabled:cursor-not-allowed text-sm font-medium transition-opacity hover:opacity-90 cursor-pointer"
      >
        Pay {quotedAmount.toFixed(4)} {asset} &amp; Vend{" "}
        {billCategory === "airtime" ? "Airtime" : billCategory === "data" ? "Data" : "Token"}
      </button>
    </form>
  );
}
