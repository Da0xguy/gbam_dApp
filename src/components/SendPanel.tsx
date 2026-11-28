"use client";
import { apiFetch } from "@/lib/api-fetch";
import { getAssetRateNgn } from "@/lib/rate";

import { useEffect, useState } from "react";
import { useSignAndSendTransaction, useWallets } from "@privy-io/react-auth/solana";
import { ArrowUpRight, CheckCircle2, Globe, Landmark, Loader2, Search, ShieldCheck } from "lucide-react";
import { formatNgn, formatUsdc, shortAddress } from "@/lib/formatters";
import type {
  OrderRecord,
  RateInfo,
  SnsResolution,
  StablecoinAsset,
  WalletProfile,
  SolanaNetwork,
} from "@/lib/types";

interface SendPanelProps {
  wallet: WalletProfile;
  rate: RateInfo;
  network: SolanaNetwork;
  onRefreshWallet: (handle: string) => Promise<WalletProfile | null>;
  initialMode?: "handle" | "bank" | "crosschain";
  initialRecipient?: string;
  onSuccess: (order: OrderRecord, updatedWallet: WalletProfile) => void;
}

const QUICK_HANDLES = ["ada@gbam.sol", "amaka@gbam.sol", "chidi@gbam.sol", "saro@gbam.sol"];
const PRESET_AMOUNTS = [1000, 5000, 15000, 50000];
const NG_BANKS = ["GTBank", "Access Bank", "Zenith Bank", "Kuda Microfinance", "OPay", "UBA"];
const TARGET_CHAINS = ["Base", "Arbitrum", "Optimism", "Ethereum"];

export function SendPanel({
  wallet,
  rate,
  network,
  onRefreshWallet,
  initialMode = "handle",
  initialRecipient,
  onSuccess,
}: SendPanelProps) {
  const { signAndSendTransaction } = useSignAndSendTransaction();
  const { wallets: solanaWallets } = useWallets();
  const defaultQuickHandle =
    initialRecipient ||
    (wallet.handle === "amaka@gbam.sol" ? "tunde@gbam.sol" : "amaka@gbam.sol");

  const [sendMode, setSendMode] = useState<"handle" | "bank" | "crosschain">(initialMode);
  const [asset, setAsset] = useState<StablecoinAsset>("USDC");

  // Handle send state
  const [recipientInput, setRecipientInput] = useState(defaultQuickHandle);
  const [resolved, setResolved] = useState<SnsResolution | null>(null);
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);

  // Bank send state
  const [bankName, setBankName] = useState("GTBank");
  const [accountNumber, setAccountNumber] = useState("0149281740");
  const [accountName, setAccountName] = useState("Chidi Okafor");
  const [verifyingNuban, setVerifyingNuban] = useState(false);

  // Cross-chain state
  const [targetChain, setTargetChain] = useState("Base");
  const [crossChainDest, setCrossChainDest] = useState("0x71C7656EC7ab88b098defB751B7401B5f6d8976F");

  const [amountInput, setAmountInput] = useState("5000");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [completedOrder, setCompletedOrder] = useState<OrderRecord | null>(null);
  const [freshWallet, setFreshWallet] = useState<WalletProfile | null>(null);
  const [refreshingBalance, setRefreshingBalance] = useState(true);

  useEffect(() => {
    let active = true;
    setRefreshingBalance(true);
    void onRefreshWallet(wallet.handle)
      .then((updated) => {
        if (active && updated) setFreshWallet(updated);
      })
      .finally(() => {
        if (active) setRefreshingBalance(false);
      });
    return () => {
      active = false;
    };
  }, [onRefreshWallet, wallet.handle]);

  function encodeBase58(bytes: Uint8Array) {
    const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    let value = 0n;
    for (const byte of bytes) value = (value << 8n) + BigInt(byte);
    let encoded = "";
    while (value > 0n) {
      const remainder = Number(value % 58n);
      value /= 58n;
      encoded = alphabet[remainder] + encoded;
    }
    for (const byte of bytes) {
      if (byte !== 0) break;
      encoded = `1${encoded}`;
    }
    return encoded || "1";
  }

  useEffect(() => {
    setSendMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (initialRecipient) {
      setRecipientInput(initialRecipient);
      setSendMode("handle");
    }
  }, [initialRecipient]);

  useEffect(() => {
    if (sendMode !== "bank") return;
    const digits = accountNumber.replace(/\D/g, "");
    if (digits.length !== 10) return;

    let cancelled = false;
    setVerifyingNuban(true);
    apiFetch("/api/wallet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "resolve_nuban",
        bankName,
        accountNumber: digits,
      }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data.verified && data.accountName) {
          setAccountName(data.accountName);
        }
      })
      .catch(() => {
        // Keep existing accountName on transient failure
      })
      .finally(() => {
        if (!cancelled) setVerifyingNuban(false);
      });

    return () => {
      cancelled = true;
    };
  }, [accountNumber, bankName, sendMode]);

  useEffect(() => {
    if (sendMode !== "handle") return;
    const query = recipientInput.trim();
    if (!query) {
      setResolved(null);
      setResolveError(null);
      return;
    }

    const timer = setTimeout(async () => {
      setResolving(true);
      setResolveError(null);
      try {
        const res = await apiFetch(`/api/sns/resolve?name=${encodeURIComponent(query)}`);
        const data = await res.json();
        if (!res.ok) {
          setResolved(null);
          setResolveError(data.error ?? "Handle not found");
        } else {
          setResolved(data as SnsResolution);
        }
      } catch {
        setResolveError("Unable to reach SNS resolver.");
      } finally {
        setResolving(false);
      }
    }, 220);

    return () => clearTimeout(timer);
  }, [recipientInput, sendMode]);

  const parsedNgn = Number(amountInput.replace(/,/g, ""));
  const validNgn = Number.isFinite(parsedNgn) && parsedNgn >= 100;
  const quotedToken = validNgn
    ? Number((parsedNgn / getAssetRateNgn(rate, asset, true)).toFixed(4))
    : 0;
  const balanceWallet = freshWallet ?? wallet;
  const availableAssetBalance = balanceWallet.balances[asset] ?? 0;
  const insufficientBalance = quotedToken > availableAssetBalance;
  const validBank = bankName.trim().length > 1 && /^\d{10}$/.test(accountNumber.replace(/\D/g, ""));
  const validCrossChain = crossChainDest.trim().length >= 10;

  const canSubmit =
    validNgn &&
    !insufficientBalance &&
    !refreshingBalance &&
    !submitting &&
    ((sendMode === "handle" && Boolean(resolved)) ||
      (sendMode === "bank" && validBank) ||
      (sendMode === "crosschain" && validCrossChain));

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setSubmitError(null);
    try {
      if (sendMode === "bank") {
        const res = await apiFetch("/api/wallet", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "cashout",
            handle: wallet.handle,
            asset,
            amountNgn: parsedNgn,
            bankName,
            accountNumber: accountNumber.replace(/\D/g, ""),
            accountName,
            routeLabel: "Nigerian Bank NIP (Licensed Partner Sandbox)",
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Bank transfer failed.");
        setCompletedOrder(data.order);
        onSuccess(data.order, data.wallet);
        return;
      }
      if (sendMode === "crosschain") {
        throw new Error("Cross-chain transfers are not enabled yet. Choose a Solana recipient instead.");
      }

      const quoteRes = await apiFetch("/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amountNgn: parsedNgn,
          type: "send",
          asset,
          recipient: resolved?.domain,
          memo: note || undefined,
        }),
      });
      const quoteData = await quoteRes.json();
      if (!quoteRes.ok) throw new Error(quoteData.error ?? "Could not generate quote.");

      const createRes = await apiFetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "send",
          handle: wallet.handle,
          asset,
          amountNgn: parsedNgn,
          reference: quoteData.reference,
          recipient: resolved?.domain,
          note,
        }),
      });
      const createData = await createRes.json();
      if (!createRes.ok) throw new Error(createData.error ?? "Could not create transfer.");

      const connectedWallet = solanaWallets.find((candidate) => candidate.address === wallet.address);
      if (!connectedWallet) throw new Error("Your signed-in Privy Solana wallet is not available. Please sign in again.");

      const prepareRes = await apiFetch(`/api/orders/${createData.order.id}/prepare`, { method: "POST" });
      const prepareData = await prepareRes.json();
      if (!prepareRes.ok) throw new Error(prepareData.error ?? "Could not prepare the Solana transfer.");

      const transactionBytes = Uint8Array.from(atob(prepareData.transaction as string), (character) => character.charCodeAt(0));
      const { signature } = await signAndSendTransaction({
        transaction: transactionBytes,
        wallet: connectedWallet,
        chain: `solana:${network}` as "solana:mainnet" | "solana:devnet" | "solana:testnet",
      });

      const payRes = await apiFetch(`/api/orders/${createData.order.id}/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signature: encodeBase58(signature) }),
      });
      const payData = await payRes.json();
      if (!payRes.ok) throw new Error(payData.error ?? "Solana transfer failed.");

      setCompletedOrder(payData.order);
      onSuccess(payData.order, payData.wallet);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Transfer failed.");
    } finally {
      setSubmitting(false);
    }
  }

  if (completedOrder) {
    return (
      <div className="card-elevated rounded-[24px] p-6 sm:p-8 space-y-6">
        <div className="flex items-start gap-3.5">
          <div className="h-11 w-11 rounded-full bg-deep-verdant/15 text-deep-verdant flex items-center justify-center shrink-0">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs text-ash-gray">{completedOrder.routeLabel}</p>
            <h3 className="text-2xl font-normal tracking-[-0.03em] text-ink mt-0.5 tabular-nums">
              {formatNgn(completedOrder.amountNgn)}
            </h3>
            <p className="text-sm text-ash-gray mt-1 tabular-nums">
              {completedOrder.amountUsdc.toFixed(4)} {completedOrder.asset} to{" "}
              {completedOrder.counterparty}
            </p>
          </div>
        </div>

        <div className="border-t border-border pt-4 space-y-2.5 text-sm">
          <div className="flex items-center justify-between gap-4">
            <span className="text-ash-gray">Network fee</span>
            <span className="text-ash-gray font-medium">{completedOrder.feeSponsored ? "Sponsored" : "Paid in SOL by sender"}</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-ash-gray">Locked rate vs mid-market</span>
            <span className="text-ink tabular-nums">
              ₦{completedOrder.rateNgnPerUsd.toLocaleString("en-NG")} (Mid: ₦
              {completedOrder.midRateNgn.toLocaleString("en-NG")})
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-ash-gray">Solana signature</span>
            <span className="font-mono text-xs text-ink">
              {shortAddress(completedOrder.solanaSignature ?? "", 8)}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setCompletedOrder(null);
            setNote("");
          }}
          className="w-full min-h-[48px] rounded-full bg-ink text-canvas text-sm font-medium transition-opacity hover:opacity-90 cursor-pointer"
        >
          Send another transfer
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSend} className="card-elevated rounded-[24px] p-6 sm:p-8 space-y-6">
      {/* Mode switcher */}
      <div className="inline-flex w-full p-1 rounded-full bg-subtle gap-1">
        {(
          [
            { id: "handle", label: "@gbam.sol", Icon: ArrowUpRight },
            { id: "bank", label: "NGN Bank", Icon: Landmark },
            { id: "crosschain", label: "Cross-chain", Icon: Globe },
          ] as const
        ).map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSendMode(id)}
            className={`flex-1 min-h-[40px] rounded-full text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              sendMode === id
                ? "bg-surface text-ink shadow-xs"
                : "text-ash-gray hover:text-ink"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* Stablecoin selector */}
      <div className="space-y-2">
        <span className="block text-xs text-ash-gray">Pay from stablecoin balance</span>
        <div className="grid grid-cols-2 gap-2.5">
          {(["USDC", "USDG"] as const).map((coin) => (
            <button
              key={coin}
              type="button"
              onClick={() => setAsset(coin)}
              className={`min-h-[48px] px-4 rounded-2xl border text-left transition-colors cursor-pointer flex items-center justify-between ${
                asset === coin
                  ? "border-electric-iris bg-electric-iris/5 text-ink"
                  : "border-border bg-canvas text-ash-gray hover:text-ink"
              }`}
            >
              <div>
                <p className="text-sm font-medium text-ink">{coin}</p>
              </div>
              <span className="text-xs font-mono tabular-nums text-ink">
                {(balanceWallet.balances[coin] ?? 0).toFixed(2)}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Recipient Section by Mode */}
      {sendMode === "handle" && (
        <div className="space-y-2.5">
          <label htmlFor="send-recipient" className="block text-sm text-ash-gray">
            Recipient (@gbam.sol handle or Solana address)
          </label>
          <div className="relative">
            <input
              id="send-recipient"
              type="text"
              value={recipientInput}
              onChange={(e) => setRecipientInput(e.target.value)}
              placeholder="e.g. amaka@gbam.sol"
              className="w-full min-h-[48px] rounded-2xl bg-canvas border border-border px-4 pr-10 text-base text-ink placeholder:text-silver-mist focus:outline-none focus:border-electric-iris"
            />
            <div className="absolute right-4 top-1/2 -translate-y-1/2 text-ash-gray">
              {resolving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {QUICK_HANDLES.filter((h) => h !== wallet.handle).map((handle) => (
              <button
                key={handle}
                type="button"
                onClick={() => setRecipientInput(handle)}
                className={`min-h-[34px] px-3 rounded-full text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  recipientInput.trim().toLowerCase() === handle
                    ? "bg-ink text-canvas"
                    : "bg-subtle text-ash-gray hover:text-ink"
                }`}
              >
                {handle}
              </button>
            ))}
          </div>

          {resolved && (
            <div className="text-xs text-deep-verdant flex flex-wrap items-center justify-between gap-2 pt-1">
              <span>
                {resolved.ownerLabel} · SNS {resolved.subdomain}
                {resolved.preferredAsset !== asset
                  ? ` (Auto-swap ${asset} → ${resolved.preferredAsset} via Jupiter)`
                  : ""}
              </span>
              <span className="font-mono text-ash-gray">
                {shortAddress(resolved.address, 5)}
              </span>
            </div>
          )}
          {resolveError && <p className="text-xs text-red-600 dark:text-red-400">{resolveError}</p>}
        </div>
      )}

      {sendMode === "bank" && (
        <div className="space-y-3">
          <div>
            <label htmlFor="bank-select" className="block text-sm text-ash-gray mb-1.5">
              Nigerian bank
            </label>
            <select
              id="bank-select"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              className="w-full min-h-[46px] rounded-2xl bg-canvas border border-border px-4 text-sm text-ink focus:outline-none focus:border-electric-iris"
            >
              {NG_BANKS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="nuban" className="block text-xs text-ash-gray mb-1">
                Account number (10 digits)
              </label>
              <input
                id="nuban"
                type="text"
                maxLength={10}
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                className="w-full min-h-[44px] rounded-2xl bg-canvas border border-border px-4 text-sm font-mono tabular-nums text-ink focus:outline-none focus:border-electric-iris"
              />
            </div>
            <div>
              <label htmlFor="acct-name" className="block text-xs text-ash-gray mb-1">
                {verifyingNuban ? "Verifying NUBAN..." : "Verified account name"}
              </label>
              <input
                id="acct-name"
                type="text"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                className="w-full min-h-[44px] rounded-2xl bg-canvas border border-border px-4 text-sm text-ink focus:outline-none focus:border-electric-iris"
              />
            </div>
          </div>
        </div>
      )}

      {sendMode === "crosschain" && (
        <div className="space-y-3">
          <div>
            <span className="block text-sm text-ash-gray mb-1.5">Destination chain</span>
            <div className="grid grid-cols-4 gap-2">
              {TARGET_CHAINS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setTargetChain(c)}
                  className={`min-h-[38px] rounded-full text-xs font-medium transition-colors cursor-pointer ${
                    targetChain === c
                      ? "bg-ink text-canvas"
                      : "bg-subtle text-ash-gray hover:text-ink"
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label htmlFor="xchain-addr" className="block text-xs text-ash-gray mb-1">
              Destination wallet ({asset === "USDC" ? "Circle CCTP" : "NEAR Intents"})
            </label>
            <input
              id="xchain-addr"
              type="text"
              value={crossChainDest}
              onChange={(e) => setCrossChainDest(e.target.value)}
              className="w-full min-h-[46px] rounded-2xl bg-canvas border border-border px-4 text-xs font-mono text-ink focus:outline-none focus:border-electric-iris"
            />
          </div>
        </div>
      )}

      {/* Amount in Naira */}
      <div className="space-y-2.5">
        <label htmlFor="send-amount" className="block text-sm text-ash-gray">
          Amount (₦)
        </label>
        <div className="relative">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-lg text-ash-gray">
            ₦
          </span>
          <input
            id="send-amount"
            type="number"
            min={100}
            step="100"
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            className="w-full min-h-[52px] rounded-2xl bg-canvas border border-border pl-9 pr-4 text-xl font-normal tracking-[-0.02em] tabular-nums text-ink focus:outline-none focus:border-electric-iris"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {PRESET_AMOUNTS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setAmountInput(String(preset))}
              className={`min-h-[34px] px-3 rounded-full text-xs tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                Number(amountInput) === preset
                  ? "bg-ink text-canvas"
                  : "bg-subtle text-ash-gray hover:text-ink"
              }`}
            >
              ₦{preset.toLocaleString("en-NG")}
            </button>
          ))}
        </div>

        {/* Transparent Rate-Lock & Zero-Fee Summary */}
        <div className="rounded-2xl bg-subtle/70 p-4 space-y-1.5 text-xs tabular-nums">
          <div className="flex items-center justify-between">
            <span className="text-ash-gray">You spend</span>
            <span className="text-ink font-medium">
              {quotedToken.toFixed(4)} {asset}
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
            <span className="text-ash-gray font-medium">
              {refreshingBalance ? "Checking live balance…" : "Paid in SOL by your wallet"}
            </span>
          </div>
        </div>
      </div>

      {sendMode !== "bank" && (
        <div>
          <label htmlFor="send-note" className="block text-xs text-ash-gray mb-1.5">
            Message / Note (optional)
          </label>
          <input
            id="send-note"
            type="text"
            maxLength={80}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Money moves like messages..."
            className="w-full min-h-[44px] rounded-2xl bg-canvas border border-border px-4 text-sm text-ink placeholder:text-silver-mist focus:outline-none focus:border-electric-iris"
          />
        </div>
      )}

      {insufficientBalance && (
        <p className="text-xs text-red-600 dark:text-red-400">
          Insufficient {asset} balance. Available: {availableAssetBalance.toFixed(4)} {asset}.
        </p>
      )}
      {submitError && <p className="text-xs text-red-600 dark:text-red-400">{submitError}</p>}

      <button
        type="submit"
        disabled={!canSubmit}
        className="w-full min-h-[48px] rounded-full bg-ink text-canvas disabled:opacity-40 disabled:cursor-not-allowed text-sm font-medium flex items-center justify-center gap-2 transition-opacity hover:opacity-90 cursor-pointer"
      >
        {submitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Signing via {wallet.provider.split(" ")[0]}...
          </>
        ) : (
          <>
            Send {validNgn ? formatNgn(parsedNgn) : ""}
          </>
        )}
      </button>
    </form>
  );
}
