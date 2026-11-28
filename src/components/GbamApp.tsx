"use client";
import { apiFetch } from "@/lib/api-fetch";
import { assetToNgn } from "@/lib/rate";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Bot,
  Check,
  ChevronsUpDown,
  Eye,
  EyeOff,
  Home,
  Landmark,
  Link2,
  LogOut,
  Moon,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  RotateCcw,
  Send,
  Smartphone,
  Sprout,
  Store,
  Sun,
  Wallet,
  X,
} from "lucide-react";
import {
  formatNgn,
  getStatusLabel,
  relativeTime,
  shortAddress,
} from "@/lib/formatters";
import type {
  AgentPass,
  OrderRecord,
  PaymentRequest,
  RateInfo,
  SigningMode,
  StablecoinAsset,
  WalletProfile,
} from "@/lib/types";
import { AirtimePanel } from "./AirtimePanel";
import { ConstellationCanvas } from "./ConstellationCanvas";
import { EarnView } from "./EarnView";
import { GbamLogo } from "./GbamLogo";
import { OrderDetailModal } from "./OrderDetailModal";
import { RampsView } from "./RampsView";
import { ReceivePanel } from "./ReceivePanel";
import { SendPanel } from "./SendPanel";
import { WalletModeModal } from "./WalletModeModal";

type ActiveTab = "home" | "ramps" | "airtime" | "earn";
type ActivityFilter = "all" | "bills" | "transfers";

export interface InitialGbamData {
  wallet: WalletProfile;
  rate: RateInfo;
  orders: OrderRecord[];
  agentPasses: AgentPass[];
  paymentRequests: PaymentRequest[];
  network?: "mainnet" | "devnet" | "testnet";
  balanceStatus?: "live" | "stale" | "unavailable";
  balanceError?: string;
  solBalance?: number;
}

export function GbamApp({ initialData, onSignOut }: { initialData: InitialGbamData; onSignOut: () => void }) {
  const [signedIn, setSignedIn] = useState(true);
  const [darkMode, setDarkMode] = useState(false);
  const [activeHandle, setActiveHandle] = useState<string>(initialData.wallet.handle);
  const [activeTab, setActiveTab] = useState<ActiveTab>("home");
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const [hideBalance, setHideBalance] = useState(false);
  const [coinFilter, setCoinFilter] = useState<"ALL" | StablecoinAsset>("ALL");
  const [coinMenuOpen, setCoinMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  const [wallet, setWallet] = useState<WalletProfile>(initialData.wallet);
  const [rate, setRate] = useState<RateInfo>(initialData.rate);
  const [orders, setOrders] = useState<OrderRecord[]>(initialData.orders);
  const [agentPasses, setAgentPasses] = useState<AgentPass[]>(initialData.agentPasses);
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequest[]>(
    initialData.paymentRequests
  );
  const [solanaNetwork, setSolanaNetwork] = useState(initialData.network ?? "devnet");
  const [balanceStatus, setBalanceStatus] = useState<"live" | "stale" | "unavailable">(initialData.balanceStatus ?? "unavailable");
  const [balanceError, setBalanceError] = useState(initialData.balanceError ?? "Balance has not synced with Solana yet.");
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [showSendModal, setShowSendModal] = useState(false);
  const [prefillRecipient, setPrefillRecipient] = useState<string | undefined>(undefined);
  const [showReceiveModal, setShowReceiveModal] = useState(false);
  const [showWalletModal, setShowWalletModal] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const coinRef = useRef<HTMLDivElement | null>(null);
  const hasMountedRef = useRef(false);

  useEffect(() => {
    setHydrated(true);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add("dark");
    else root.classList.remove("dark");
  }, [darkMode]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
      if (coinRef.current && !coinRef.current.contains(e.target as Node)) {
        setCoinMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  // Support shared payment links like /?pay=ada@gbam.sol
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const payTarget = params.get("pay")?.trim();
    if (payTarget) {
      setPrefillRecipient(payTarget);
      setSignedIn(true);
      setActiveTab("home");
      setShowSendModal(true);
    }
  }, []);

  const loadWalletState = useCallback(async (handle: string): Promise<WalletProfile | null> => {
    setLoadError(null);
    try {
      const res = await apiFetch(`/api/wallet?handle=${encodeURIComponent(handle)}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        setLoadError("Could not refresh wallet state.");
        return null;
      }
      const data = await res.json();
      setWallet(data.wallet);
      setSolanaNetwork(data.network ?? "devnet");
      setBalanceStatus(data.balanceStatus ?? "unavailable");
      setBalanceError(data.balanceError ?? "");
      setRate(data.rate);
      setOrders(data.orders);
      setAgentPasses(data.agentPasses ?? []);
      setPaymentRequests(data.paymentRequests ?? []);
      return data.wallet as WalletProfile;
    } catch {
      setLoadError("Network error while syncing wallet.");
      return null;
    }
  }, []);

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    loadWalletState(activeHandle);
  }, [activeHandle, loadWalletState]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      void loadWalletState(activeHandle);
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [activeHandle, loadWalletState]);

  function notify(message: string) {
    setToastMsg(message);
    setTimeout(() => setToastMsg(null), 2600);
  }

  async function handleRefresh() {
    setRefreshing(true);
    await loadWalletState(activeHandle);
    setRefreshing(false);
    notify("On-chain balances & activity synced");
  }

  function handleOrderMutation(order: OrderRecord | null, updatedWallet?: WalletProfile) {
    if (order) {
      setOrders((prev) => {
        const exists = prev.some((o) => o.id === order.id);
        return exists ? prev.map((o) => (o.id === order.id ? order : o)) : [order, ...prev];
      });
      if (order.status === "success") {
        notify(`${formatNgn(order.amountNgn)} · ${order.counterparty} confirmed`);
      } else if (order.status === "refunded") {
        notify(`Refunded ${order.amountUsdc.toFixed(4)} ${order.asset} to wallet`);
      }
    }
    if (updatedWallet) {
      setWallet(updatedWallet);
    }
  }

  async function handleSharePaymentLink() {
    const link = `${typeof window !== "undefined" ? window.location.origin : "https://gbam.sol"}/?pay=${encodeURIComponent(wallet.handle)}`;
    try {
      await navigator.clipboard.writeText(link);
      notify(`Copied payment link for ${wallet.handle}`);
    } catch {
      notify(`Handle: ${wallet.handle}`);
    }
    setAccountMenuOpen(false);
  }

  async function startSession(
    handle: "tunde@gbam.sol" | "ada@gbam.sol",
    signingMode?: SigningMode,
    email?: string
  ) {
    setActiveHandle(handle);
    setSignedIn(true);
    setActiveTab("home");
    if (signingMode) {
      await apiFetch("/api/wallet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "switch_signing_mode",
          handle,
          signingMode,
          email,
        }),
      });
      await loadWalletState(handle);
    }
  }

  const usdcBal = wallet.balances.USDC ?? 0;
  const usdgBal = wallet.balances.USDG ?? 0;
  const displayedStablecoin =
    coinFilter === "USDC" ? usdcBal : coinFilter === "USDG" ? usdgBal : usdcBal + usdgBal;
  const displayedNaira =
    coinFilter === "USDC"
      ? assetToNgn(usdcBal, rate, "USDC")
      : coinFilter === "USDG"
        ? assetToNgn(usdgBal, rate, "USDG")
        : assetToNgn(usdcBal, rate, "USDC") + assetToNgn(usdgBal, rate, "USDG");

  const filteredOrders = orders.filter((order) => {
    const isBill =
      order.type === "airtime" || order.type === "data" || order.type === "electricity";
    if (activityFilter === "bills") return isBill;
    if (activityFilter === "transfers") return !isBill;
    return true;
  });

  const navItems: { id: ActiveTab; label: string; Icon: typeof Home }[] = [
    { id: "home", label: "Home", Icon: Home },
    { id: "ramps", label: "Add & Cash out", Icon: Landmark },
    { id: "airtime", label: "Airtime & Bills", Icon: Smartphone },
    { id: "earn", label: "Earn", Icon: Sprout },
  ];

  if (!signedIn) {
    return (
      <div className="min-h-screen bg-canvas text-ink">
        <header className="max-w-[1280px] mx-auto px-6 h-[72px] flex items-center justify-between">
          <div className="inline-flex items-center gap-2.5 text-lg font-medium tracking-[-0.03em] text-ink">
            <GbamLogo size={32} />
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Toggle theme"
              className="h-10 w-10 rounded-full bg-surface shadow-xs flex items-center justify-center text-ink cursor-pointer"
            >
              {darkMode ? <Sun className="h-4 w-4 text-saffron-spark" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => startSession("tunde@gbam.sol", "embedded-google")}
              className="min-h-[42px] px-5 rounded-full bg-electric-iris text-white text-sm font-medium cursor-pointer hover:bg-electric-iris-hover transition-colors"
            >
              Open gbam
            </button>
          </div>
        </header>

        <main className="max-w-[1180px] mx-auto px-6 py-10 sm:py-16 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-7 space-y-6">
            <p className="text-xs font-semibold uppercase tracking-[0.04em] text-saffron-text">
              Solana-native · Non-custodial · Naira-first
            </p>
            <h1 className="text-[clamp(2.75rem,5.5vw,4.5rem)] font-normal tracking-[-0.04em] leading-[1.04] text-ink [text-wrap:balance]">
              Send naira. Gbam.
            </h1>
            <p className="text-lg sm:text-xl font-normal text-ink/90 tracking-[-0.02em]">
              Money wey dey land gbam. <span className="text-electric-iris">Zero fees. Gbam.</span>
            </p>
            <p className="text-base font-light text-ash-gray max-w-xl leading-relaxed">
              Hold <span className="text-ink font-normal">USDC</span> and{" "}
              <span className="text-ink font-normal">USDG</span> on Solana, see
              balances and spend in ₦ via <span className="text-ink font-normal">@gbam.sol</span>{" "}
              handles, NGN bank transfers, NQR, CCTP/NEAR Intents, and Paystack bills — with ₦0
              network fees sponsored by Kora.
            </p>

            {/* Login: Google or Apple only */}
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => startSession("tunde@gbam.sol", "embedded-google")}
                  className="min-h-[48px] px-7 rounded-full bg-electric-iris text-white text-sm font-medium cursor-pointer hover:bg-electric-iris-hover transition-colors"
                >
                  Continue with Google
                </button>
                <button
                  type="button"
                  onClick={() => startSession("tunde@gbam.sol", "embedded-apple")}
                  className="min-h-[48px] px-7 rounded-full bg-ink text-canvas text-sm font-medium cursor-pointer hover:opacity-90 transition-opacity"
                >
                  Continue with Apple
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-ash-gray">
                <span>Sign in with Google or Apple</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => startSession("ada@gbam.sol", "embedded-apple")}
                  className="text-electric-iris hover:underline cursor-pointer"
                >
                  Merchant Demo (ada@gbam.sol)
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 relative flex items-center justify-center">
            <div className="absolute inset-0 flex items-center justify-center opacity-70 pointer-events-none">
              <ConstellationCanvas darkMode={darkMode} />
            </div>
            <div className="relative w-full card-elevated rounded-[24px] p-8 space-y-6">
              <div className="flex items-center justify-between text-xs text-ash-gray">
                <span>tunde@gbam.sol</span>
                <span className="text-deep-verdant font-medium">Kora sponsored · ₦0 fee</span>
              </div>
              <div>
                <p className="text-sm text-ash-gray">Naira-first balance</p>
                <p className="text-[42px] font-normal tracking-[-0.04em] tabular-nums text-ink mt-1">
                  {formatNgn(assetToNgn(wallet.balances.USDC, rate, "USDC") + assetToNgn(wallet.balances.USDG, rate, "USDG"))}
                </p>
                <p className="text-xs text-ash-gray mt-1 tabular-nums">
                  {wallet.balances.USDC.toFixed(2)} USDC + {wallet.balances.USDG.toFixed(2)} USDG
                </p>
              </div>
              <div className="border-t border-border pt-4 flex items-center justify-between text-xs text-ash-gray tabular-nums">
                <span>{rate.source} · {rate.cryptoSource ?? "Stablecoin price unavailable"}</span>
                <span>₦{rate.midRateNgn.toLocaleString("en-NG")}/$</span>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div id="top" className="min-h-screen bg-canvas text-ink pb-24 md:pb-16">
      {/* Talise-inspired Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-canvas/90 backdrop-blur-md">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-[76px] flex items-center justify-between gap-4">
          {/* Left: Brand Lockup */}
          <button
            type="button"
            onClick={() => setActiveTab("home")}
            className="inline-flex items-center gap-2 text-lg font-medium tracking-[-0.03em] text-ink whitespace-nowrap shrink-0 cursor-pointer"
          >
            <GbamLogo size={34} />
          </button>

          {/* Center: Floating White Pill Nav */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-1 p-1.5 rounded-full bg-surface shadow-[0_2px_14px_rgba(0,0,0,0.05)] border border-border/40"
          >
            {navItems.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`min-h-[38px] px-4 rounded-full text-[13px] font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? "bg-subtle text-ink" : "text-ash-gray hover:text-ink"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right: Quick Action Circles + Handle + Avatar Dropdown */}
          <div className="flex items-center gap-2.5 shrink-0" ref={menuRef}>
            <button
              type="button"
              onClick={() => setActiveTab("ramps")}
              aria-label="Add money and cash out"
              title="Add money & cash out"
              className="hidden sm:flex h-10 w-10 rounded-full bg-surface shadow-[0_2px_10px_rgba(0,0,0,0.05)] border border-border/40 items-center justify-center text-ink hover:opacity-85 cursor-pointer"
            >
              <Landmark className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setShowWalletModal(true)}
              aria-label="Wallet and signing mode"
              title="Wallet & signing mode"
              className="hidden sm:flex h-10 w-10 rounded-full bg-surface shadow-[0_2px_10px_rgba(0,0,0,0.05)] border border-border/40 items-center justify-center text-ink hover:opacity-85 cursor-pointer"
            >
              <Wallet className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setShowReceiveModal(true)}
              aria-label="Show Solana Pay QR"
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-full hover:bg-surface/80 text-xs sm:text-sm text-ink transition-colors cursor-pointer whitespace-nowrap"
            >
              <span className="font-medium">{wallet.handle}</span>
              <QrCode className="h-3.5 w-3.5 text-ash-gray" />
            </button>

            {/* Avatar Trigger */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setAccountMenuOpen((o) => !o)}
                aria-label="Account menu"
                aria-expanded={accountMenuOpen}
                className="h-10 w-10 rounded-full bg-electric-iris text-white text-sm font-semibold flex items-center justify-center shadow-xs cursor-pointer hover:opacity-90"
              >
                {activeHandle === "ada@gbam.sol" ? "AD" : "TU"}
              </button>

              {accountMenuOpen && (
                <div className="absolute right-0 mt-2.5 w-72 rounded-[24px] bg-surface shadow-[0_12px_36px_rgba(0,0,0,0.12)] border border-border/60 p-2 z-50">
                  <div className="flex items-center gap-3 px-3 py-3 border-b border-border/70">
                    <div className="h-10 w-10 rounded-full bg-electric-iris text-white text-sm font-semibold flex items-center justify-center shrink-0">
                      {activeHandle === "ada@gbam.sol" ? "AD" : "TU"}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink truncate">{wallet.handle}</p>
                      <p className="text-xs text-ash-gray truncate">{wallet.email}</p>
                    </div>
                  </div>

                  <div className="py-1.5 space-y-0.5 text-sm">
                    <button
                      type="button"
                      onClick={handleSharePaymentLink}
                      className="w-full px-3 py-2.5 rounded-xl hover:bg-subtle flex items-center gap-3 text-ink cursor-pointer text-left"
                    >
                      <Link2 className="h-4 w-4 text-ash-gray" />
                      <span>Share payment link</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("home");
                        setAccountMenuOpen(false);
                      }}
                      className="w-full px-3 py-2.5 rounded-xl hover:bg-subtle flex items-center gap-3 text-ink cursor-pointer text-left"
                    >
                      <Receipt className="h-4 w-4 text-ash-gray" />
                      <span>Activity</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("ramps");
                        setAccountMenuOpen(false);
                      }}
                      className="w-full px-3 py-2.5 rounded-xl hover:bg-subtle flex items-center gap-3 text-ink cursor-pointer text-left"
                    >
                      <Landmark className="h-4 w-4 text-ash-gray" />
                      <span>Add money &amp; cash out</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowReceiveModal(true);
                        setAccountMenuOpen(false);
                      }}
                      className="w-full px-3 py-2.5 rounded-xl hover:bg-subtle flex items-center gap-3 text-ink cursor-pointer text-left"
                    >
                      <QrCode className="h-4 w-4 text-ash-gray" />
                      <span>Solana Pay QR</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("earn");
                        setAccountMenuOpen(false);
                      }}
                      className="w-full px-3 py-2.5 rounded-xl hover:bg-subtle flex items-center gap-3 text-ink cursor-pointer text-left"
                    >
                      <Bot className="h-4 w-4 text-ash-gray" />
                      <span>Agent Passes &amp; Requests</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowWalletModal(true);
                        setAccountMenuOpen(false);
                      }}
                      className="w-full px-3 py-2.5 rounded-xl hover:bg-subtle flex items-center gap-3 text-ink cursor-pointer text-left"
                    >
                      <Wallet className="h-4 w-4 text-ash-gray" />
                      <span>Wallet &amp; Signing Mode</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDarkMode((d) => !d)}
                      className="w-full px-3 py-2.5 rounded-xl hover:bg-subtle flex items-center gap-3 text-ink cursor-pointer text-left"
                    >
                      {darkMode ? (
                        <Sun className="h-4 w-4 text-saffron-spark" />
                      ) : (
                        <Moon className="h-4 w-4 text-ash-gray" />
                      )}
                      <span>{darkMode ? "Light mode" : "Dark mode (Dala Void)"}</span>
                    </button>
                  </div>

                  <div className="border-t border-border/70 pt-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onSignOut();
                        setAccountMenuOpen(false);
                      }}
                      className="w-full px-3 py-2.5 rounded-xl hover:bg-subtle flex items-center gap-3 text-ink cursor-pointer text-left text-sm"
                    >
                      <LogOut className="h-4 w-4 text-ash-gray" />
                      <span>Sign out / Onboarding</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-[1280px] mx-auto px-4 sm:px-6 pt-5 sm:pt-9">
        {loadError && (
          <div className="max-w-[680px] mx-auto mb-6 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-3 flex items-center justify-between text-xs text-red-700 dark:text-red-300">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={handleRefresh}
              className="underline font-medium cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        <AnimatePresence mode="wait" initial={false}>
          {activeTab === "home" && (
            <motion.div
              key="home"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="max-w-[680px] mx-auto space-y-10"
            >
              {/* Centered Balance Hero (Screenshot 1 layout + Gbam taglines) */}
              <section className="text-center space-y-4 pt-1">
                <p className="text-xs font-medium tracking-[0.01em] text-ash-gray">
                  Send naira. Gbam. <span aria-hidden="true">·</span> Money wey dey land gbam.{" "}
                  <span aria-hidden="true">·</span>{" "}
                  <span className="text-deep-verdant">Zero fees. Gbam.</span>
                </p>

                <div className="inline-flex items-center gap-2 text-sm text-ash-gray pt-1">
                  <span>{wallet.role === "merchant" ? "Merchant balance" : "Balance"}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] uppercase tracking-wide ${balanceStatus === "live" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"}`}>
                    {solanaNetwork} · {balanceStatus === "live" ? "live" : balanceStatus === "stale" ? "last synced" : "sync unavailable"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setHideBalance((v) => !v)}
                    aria-label={hideBalance ? "Show balance" : "Hide balance"}
                    className="p-1 text-ash-gray hover:text-ink cursor-pointer"
                  >
                    {hideBalance ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>

                <h1 className="text-[clamp(3rem,7vw,4.25rem)] font-normal tracking-[-0.04em] leading-none text-ink tabular-nums">
                  {hideBalance ? "₦••••••" : formatNgn(displayedNaira)}
                </h1>
                {balanceStatus === "stale" && <p className="mx-auto max-w-md text-xs text-amber-800">Showing the last confirmed balance ({relativeTime(wallet.lastOnchainBalances?.observedAt ?? "")}). Could not refresh {solanaNetwork}: {balanceError}</p>}
                {balanceStatus === "unavailable" && <p className="mx-auto max-w-md text-xs text-amber-800">Could not read this wallet from {solanaNetwork}. Cached balance may be outdated. {balanceError}</p>}
                {/* Multi-stablecoin Asset Selector Pill */}
                <div className="relative inline-block" ref={coinRef}>
                  <button
                    type="button"
                    onClick={() => setCoinMenuOpen((o) => !o)}
                    className="min-h-[36px] px-4 rounded-full bg-subtle hover:opacity-90 text-xs font-medium text-ink inline-flex items-center gap-2 tabular-nums cursor-pointer"
                  >
                    <span className="h-2 w-2 rounded-full bg-electric-iris" aria-hidden="true" />
                    <span>
                      {hideBalance
                        ? "••••"
                        : `${displayedStablecoin.toFixed(2)} ${
                            coinFilter === "ALL" ? "USD (USDC + USDG)" : coinFilter
                          }`}
                    </span>
                    <ChevronsUpDown className="h-3.5 w-3.5 text-ash-gray" />
                  </button>

                  {coinMenuOpen && (
                    <div className="absolute left-1/2 -translate-x-1/2 mt-2 w-72 rounded-2xl bg-surface shadow-[0_12px_32px_rgba(0,0,0,0.12)] border border-border/60 p-1.5 z-40 text-left">
                      {(
                        [
                          {
                            id: "ALL",
                            label: "All Stablecoins",
                            sub: "USDC + USDG combined",
                            val: (usdcBal + usdgBal).toFixed(2),
                          },
                          {
                            id: "USDC",
                            label: "USDC",
                            sub: "Available balance",
                            val: usdcBal.toFixed(2),
                          },
                          {
                            id: "USDG",
                            label: "USDG",
                            sub: "Available balance",
                            val: usdgBal.toFixed(2),
                          },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setCoinFilter(opt.id);
                            setCoinMenuOpen(false);
                          }}
                          className="w-full px-3 py-2.5 rounded-xl hover:bg-subtle flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <div>
                            <p className="text-xs font-medium text-ink">{opt.label}</p>
                            <p className="text-[11px] text-ash-gray">{opt.sub}</p>
                          </div>
                          <div className="flex items-center gap-2 tabular-nums">
                            <span className="text-xs font-mono text-ink">{opt.val}</span>
                            {coinFilter === opt.id && (
                              <Check className="h-3.5 w-3.5 text-electric-iris" />
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Primary CTA Row */}
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab("ramps")}
                    className="min-h-[48px] px-6 sm:px-7 rounded-full bg-ink text-canvas text-sm font-medium inline-flex items-center gap-2 hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="h-4 w-4" />
                    Add money
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPrefillRecipient(undefined);
                      setShowSendModal(true);
                    }}
                    className="min-h-[48px] px-7 sm:px-8 rounded-full bg-surface text-ink shadow-[0_2px_12px_rgba(0,0,0,0.06)] text-sm font-medium inline-flex items-center gap-2 hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
                  >
                    <Send className="h-4 w-4" />
                    Send
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowReceiveModal(true)}
                    className="min-h-[48px] px-6 rounded-full bg-surface text-ink shadow-[0_2px_12px_rgba(0,0,0,0.06)] text-sm font-medium inline-flex items-center gap-2 hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
                  >
                    <QrCode className="h-4 w-4" />
                    Receive
                  </button>
                </div>

                {/* Transparent Kora Fee & Signer Disclosure */}
                <div className="pt-1 flex flex-wrap items-center justify-center gap-2 text-xs text-ash-gray tabular-nums">
                  <span className="text-deep-verdant font-medium">₦0 network fee (Kora)</span>
                  <span aria-hidden="true">·</span>
                  <span>1 USD = ₦{rate.midRateNgn.toLocaleString("en-NG")}</span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setShowWalletModal(true)}
                    className="hover:text-ink underline underline-offset-2 cursor-pointer"
                  >
                    {wallet.provider}
                  </button>
                </div>

                {wallet.role === "merchant" && (
                  <p className="text-xs text-deep-verdant tabular-nums">
                    Merchant 1.5% utility commission earned:{" "}
                    {formatNgn(assetToNgn(wallet.merchantCommissionUsdc, rate, "USDC"))} (
                    {wallet.merchantCommissionUsdc.toFixed(2)} USDC)
                  </p>
                )}
              </section>

              {/* Activity Ledger */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-medium text-ink">Activity</h2>
                    <button
                      type="button"
                      onClick={handleRefresh}
                      aria-label="Refresh activity"
                      className="p-1.5 rounded-full text-ash-gray hover:text-ink cursor-pointer"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                      />
                    </button>
                  </div>

                  <div className="inline-flex items-center gap-1 p-1 rounded-full bg-subtle">
                    {(
                      [
                        { id: "all", label: "All" },
                        { id: "bills", label: "Bills" },
                        { id: "transfers", label: "Transfers" },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActivityFilter(tab.id)}
                        className={`min-h-[30px] px-3 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                          activityFilter === tab.id
                            ? "bg-surface text-ink shadow-xs"
                            : "text-ash-gray hover:text-ink"
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="card-elevated rounded-[24px] overflow-hidden">
                  {filteredOrders.length === 0 ? (
                    <div className="p-10 text-center space-y-3">
                      <div className="h-11 w-11 rounded-full bg-subtle flex items-center justify-center mx-auto">
                        <Receipt className="h-5 w-5 text-ash-gray" />
                      </div>
                      <div>
                        <p className="text-sm font-medium text-ink">No activity yet</p>
                        <p className="text-xs text-ash-gray mt-1">
                          Add money to get started. Your sends and receives will land here.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab("ramps")}
                        className="min-h-[38px] px-5 rounded-full bg-surface border border-border text-xs font-medium text-ink cursor-pointer"
                      >
                        Add money
                      </button>
                    </div>
                  ) : (
                    <div className="divide-y divide-border/70">
                      {filteredOrders.map((order) => {
                        const isInbound =
                          order.type === "receive" ||
                          order.type === "onramp" ||
                          order.status === "refunded";
                        const needsRefund = order.status === "failed_refund_needed";
                        const isBill =
                          order.type === "airtime" ||
                          order.type === "data" ||
                          order.type === "electricity";

                        return (
                          <button
                            key={order.id}
                            type="button"
                            onClick={() => setSelectedOrder(order)}
                            className="w-full min-h-[70px] px-5 py-3.5 hover:bg-subtle/50 transition-colors flex items-center justify-between gap-4 text-left cursor-pointer"
                          >
                            <div className="flex items-center gap-3.5 min-w-0">
                              <div
                                className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${
                                  needsRefund
                                    ? "bg-red-100 text-red-600 dark:bg-red-950/60 dark:text-red-400"
                                    : order.status === "refunded"
                                      ? "bg-electric-iris/15 text-electric-iris"
                                      : isInbound
                                        ? "bg-deep-verdant/15 text-deep-verdant"
                                        : "bg-subtle text-ink"
                                }`}
                              >
                                {needsRefund ? (
                                  <AlertTriangle className="h-4 w-4" />
                                ) : order.status === "refunded" ? (
                                  <RotateCcw className="h-4 w-4" />
                                ) : isBill ? (
                                  <Smartphone className="h-4 w-4" />
                                ) : isInbound ? (
                                  <ArrowDownLeft className="h-4 w-4" />
                                ) : (
                                  <ArrowUpRight className="h-4 w-4" />
                                )}
                              </div>

                              <div className="min-w-0">
                                <p className="text-sm font-medium text-ink truncate">
                                  {order.counterparty}
                                </p>
                                <p className="text-xs text-ash-gray mt-0.5 truncate">
                                  <span>{order.asset}</span>
                                  <span aria-hidden="true"> · </span>
                                  <span
                                    className={
                                      needsRefund
                                        ? "text-red-600 dark:text-red-400 font-medium"
                                        : ""
                                    }
                                  >
                                    {getStatusLabel(order.status)}
                                  </span>
                                  <span aria-hidden="true"> · </span>
                                  <span>{hydrated ? relativeTime(order.createdAt) : "Recent"}</span>
                                </p>
                              </div>
                            </div>

                            <div className="text-right shrink-0 tabular-nums">
                              <p
                                className={`text-sm font-medium ${
                                  isInbound ? "text-deep-verdant" : "text-ink"
                                }`}
                              >
                                {isInbound ? "+" : "-"}
                                {formatNgn(order.amountNgn)}
                              </p>
                              <p className="text-xs text-ash-gray mt-0.5">
                                {order.amountUsdc.toFixed(4)} {order.asset}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            </motion.div>
          )}

          {activeTab === "ramps" && (
            <motion.div
              key="ramps"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
            >
              <RampsView
                wallet={wallet}
                rate={rate}
                onShowQr={() => setShowReceiveModal(true)}
                onOpenWalletModal={() => setShowWalletModal(true)}
                onComplete={handleOrderMutation}
              />
            </motion.div>
          )}

          {activeTab === "airtime" && (
            <motion.div
              key="airtime"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="max-w-[540px] mx-auto space-y-6"
            >
              <div>
                <h1 className="text-[32px] font-normal tracking-[-0.03em] text-ink">
                  Airtime &amp; Bills
                </h1>
                <p className="text-sm text-ash-gray mt-1">
                  Spend directly in ₦ from USDC or USDG without converting to a bank first.
                </p>
              </div>
              <AirtimePanel
                wallet={wallet}
                rate={rate}
                onOrderUpdated={handleOrderMutation}
              />
            </motion.div>
          )}

          {activeTab === "earn" && (
            <motion.div
              key="earn"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
            >
              <EarnView
                wallet={wallet}
                rate={rate}
                agentPasses={agentPasses}
                paymentRequests={paymentRequests}
                onWalletUpdated={handleOrderMutation}
                onAgentPassesChanged={setAgentPasses}
                onRequestsChanged={setPaymentRequests}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Mobile Bottom Nav */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-surface/95 backdrop-blur-md border-t border-border"
      >
        <div className="grid grid-cols-4 h-16">
          {navItems.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex flex-col items-center justify-center gap-1 min-h-[44px] cursor-pointer ${
                  active ? "text-ink font-medium" : "text-ash-gray"
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="text-[11px] leading-none">
                  {id === "ramps" ? "Add/Out" : id === "airtime" ? "Bills" : label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Send Modal */}
      {showSendModal && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto relative">
            <button
              type="button"
              onClick={() => setShowSendModal(false)}
              aria-label="Close send dialog"
              className="absolute right-5 top-5 z-10 min-h-[40px] min-w-[40px] rounded-full bg-subtle flex items-center justify-center text-ink cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
            <SendPanel
              wallet={wallet}
              rate={rate}
              network={solanaNetwork}
              onRefreshWallet={loadWalletState}
              initialRecipient={prefillRecipient}
              onSuccess={(order, updated) => {
                handleOrderMutation(order, updated);
              }}
            />
          </div>
        </div>
      )}

      {/* Receive QR Modal */}
      {showReceiveModal && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto relative">
            <button
              type="button"
              onClick={() => setShowReceiveModal(false)}
              aria-label="Close receive QR dialog"
              className="absolute right-5 top-5 z-10 min-h-[40px] min-w-[40px] rounded-full bg-subtle flex items-center justify-center text-ink cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
            <ReceivePanel
              wallet={wallet}
              rate={rate}
              onSimulateIncoming={handleOrderMutation}
            />
          </div>
        </div>
      )}

      {showWalletModal && (
        <WalletModeModal
          wallet={wallet}
          onClose={() => setShowWalletModal(false)}
          onWalletUpdated={(updated) => {
            setWallet(updated);
            notify(`Linked ${updated.snsSubdomain}`);
          }}
        />
      )}

      {selectedOrder && (
        <OrderDetailModal
          order={selectedOrder}
          onClose={() => setSelectedOrder(null)}
          onRefunded={handleOrderMutation}
        />
      )}

      {toastMsg && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-full bg-ink text-canvas text-xs font-medium shadow-lg">
          {toastMsg}
        </div>
      )}
    </div>
  );
}
