"use client";

import { FormEvent, useCallback, useEffect, useRef, useState, type ComponentProps } from "react";
import { PrivyProvider, usePrivy } from "@privy-io/react-auth";
import { useCreateWallet, useWallets as useSolanaWallets } from "@privy-io/react-auth/solana";
import { createSolanaRpc, createSolanaRpcSubscriptions } from "@solana/kit";
import { LoaderCircle } from "lucide-react";
import { apiFetch, setApiTokenProvider } from "@/lib/api-fetch";
import type { InitialGbamData } from "@/components/GbamApp";
import { GbamApp } from "@/components/GbamApp";
import { GbamLogo } from "@/components/GbamLogo";
import type { SolanaNetwork } from "@/lib/solana-network";

const PRIVY_APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID;

type SessionResponse = Partial<InitialGbamData> & {
  needsOnboarding?: boolean;
  needsWallet?: boolean;
  snsDomain?: string | null;
  accountType?: "returning" | "existing-wallet-needs-link" | "new-user";
  linkedWallets?: Array<{
    address: string;
    chain_type: "solana";
    wallet_client_type?: string;
  }>;
  error?: string;
};

export function PrivyApp({ network }: { network: SolanaNetwork }) {
  if (!PRIVY_APP_ID) {
    return <WalletLoadingScreen message="Sign-in is not configured. Add NEXT_PUBLIC_PRIVY_APP_ID to enable wallet access." loading={false} />;
  }

  return (
    <PrivyProvider
      appId={PRIVY_APP_ID}
      config={getPrivyConfig(network)}
    >
      <PrivyAppSession />
    </PrivyProvider>
  );
}

function getPrivyConfig(network: SolanaNetwork) {
  type PrivySolanaChain = "solana:mainnet" | "solana:devnet" | "solana:testnet";
  const chain = `solana:${network}` as PrivySolanaChain;
  const rpcUrl = {
    mainnet: "https://api.mainnet.solana.com",
    devnet: "https://api.devnet.solana.com",
    testnet: "https://api.testnet.solana.com",
  }[network];
  const wsUrl = rpcUrl.replace(/^https:/, "wss:");
  const blockExplorerUrl = network === "mainnet"
    ? "https://explorer.solana.com"
    : `https://explorer.solana.com/?cluster=${network}`;
  const rpcs = {
    [chain]: {
      rpc: createSolanaRpc(rpcUrl),
      rpcSubscriptions: createSolanaRpcSubscriptions(wsUrl),
      blockExplorerUrl,
    },
  };

  // The SDK's generated RPC types currently narrow this map to a test-only
  // schema, while the documented config accepts all three Solana clusters.
  return {
    loginMethods: ["google", "apple", "email"] as ("google" | "apple" | "email")[],
    embeddedWallets: {
      solana: { createOnLogin: "users-without-wallets" as const },
    },
    externalWallets: { solana: { chain } },
    solana: { rpcs },
    appearance: { theme: "light" as const, accentColor: "#8052ff" as const },
  } as NonNullable<ComponentProps<typeof PrivyProvider>["config"]>;
}

function PrivyAppSession() {
  const { ready, authenticated, login, logout, getAccessToken } = usePrivy();
  const { createWallet } = useCreateWallet();
  const { wallets, ready: walletsReady } = useSolanaWallets();
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [snsName, setSnsName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [creatingWallet, setCreatingWallet] = useState(false);
  const refreshInFlight = useRef<Promise<void> | null>(null);
  const solanaAddress =
    wallets[0]?.address ??
    session?.linkedWallets?.find((wallet) => wallet.wallet_client_type === "privy")?.address ??
    session?.linkedWallets?.[0]?.address;

  const tokenProvider = useCallback(() => getAccessToken(), [getAccessToken]);
  useEffect(() => {
    setApiTokenProvider(authenticated ? tokenProvider : null);
    return () => setApiTokenProvider(null);
  }, [authenticated, tokenProvider]);

  const refreshSession = useCallback(async () => {
    if (!authenticated || !walletsReady) return;
    if (refreshInFlight.current) return refreshInFlight.current;

    const refresh = (async () => {
      setLoading(true);
      setError(null);
      try {
        const token = await getAccessToken();
        const response = await fetch("/api/auth/session", {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: "no-store",
          signal: AbortSignal.timeout(12_000),
        });
        const data = (await response.json()) as SessionResponse;
        if (!response.ok) throw new Error(data.error ?? "Could not load your account.");
        setSession(data);
      } catch (cause) {
        const timedOut = cause instanceof DOMException && cause.name === "TimeoutError";
        setError(timedOut ? "Your network is taking longer than expected. Your wallet is safe; retry when the connection improves." : cause instanceof Error ? cause.message : "Could not load your account.");
      } finally {
        setLoading(false);
        refreshInFlight.current = null;
      }
    })();
    refreshInFlight.current = refresh;
    return refresh;
  }, [authenticated, getAccessToken, walletsReady]);

  useEffect(() => {
    if (!authenticated) {
      setSession(null);
      return;
    }
    void refreshSession();
  }, [authenticated, refreshSession]);

  async function finishSignup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!solanaAddress) {
      setError("Privy is still creating your Solana wallet. Try again in a moment.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const response = await apiFetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          address: solanaAddress,
          publicHandle: snsName.trim() || undefined,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Could not create your account.");
      await refreshSession();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create your account.");
    } finally {
      setSubmitting(false);
    }
  }

  async function createSolanaWallet() {
    setCreatingWallet(true);
    setError(null);
    try {
      await createWallet();
      await refreshSession();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not create a Solana wallet. Check that embedded Solana wallets are enabled in your Privy dashboard."
      );
    } finally {
      setCreatingWallet(false);
    }
  }

  if (!ready) return <WalletLoadingScreen message="Connecting to your secure wallet…" />;
  if (!authenticated) {
    return (
      <main className="min-h-screen bg-canvas text-ink flex items-center justify-center px-5 py-12">
        <section className="w-full max-w-md rounded-3xl border border-border bg-surface p-7 sm:p-9 shadow-sm">
          <div className="flex items-center gap-2"><GbamLogo size={30} /></div>
          <h1 className="mt-8 text-3xl font-medium tracking-tight">Sign in to your wallet</h1>
          <p className="mt-2 text-sm leading-6 text-ash-gray">Continue securely with your email, Google, or Apple account. Privy creates your Solana wallet when you sign in.</p>
          {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          <button type="button" onClick={() => login({ loginMethods: ["google", "apple", "email"] })} className="mt-7 min-h-12 w-full rounded-full bg-electric-iris px-5 text-sm font-semibold text-white hover:bg-electric-iris-hover">Continue</button>
          <p className="mt-4 text-center text-xs text-ash-gray">Google · Apple · Email</p>
        </section>
      </main>
    );
  }

  if (session?.needsOnboarding || session?.needsWallet) {
    return (
      <>
      <main className="min-h-screen bg-canvas text-ink flex items-center justify-center px-5 py-12">
        <section className="w-full max-w-lg rounded-3xl border border-border bg-surface p-7 sm:p-9 shadow-sm">
          <div className="flex items-center justify-between"><GbamLogo size={28} /><button type="button" onClick={() => void logout()} className="text-sm text-ash-gray hover:text-ink">Sign out</button></div>
          <p className="mt-8 text-xs font-semibold uppercase tracking-wide text-electric-iris">Account setup</p>
          <h1 className="mt-2 text-3xl font-medium tracking-tight">Make this wallet yours</h1>
          <p className="mt-2 text-sm leading-6 text-ash-gray">Choose your gbam! payment handle. If you skip, we’ll create one for you and you can claim a custom handle once later in Settings.</p>
          <div className="mt-5 rounded-2xl bg-subtle p-4 text-xs text-ash-gray">
            {solanaAddress ? <>Privy Solana wallet <span className="mt-1 block break-all font-mono text-ink">{solanaAddress}</span></> : "Your Privy account is ready. Create its Solana wallet to finish setup."}
          </div>
          {!solanaAddress ? (
            <div className="mt-5 space-y-3">
              {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
              <button type="button" onClick={() => void createSolanaWallet()} disabled={creatingWallet} className="min-h-12 w-full rounded-full bg-electric-iris px-5 text-sm font-semibold text-white disabled:cursor-wait disabled:opacity-60">{creatingWallet ? "Creating Solana wallet…" : "Create Solana wallet"}</button>
              <p className="text-xs leading-5 text-ash-gray">If wallet creation fails, enable Solana embedded wallets in the Privy dashboard and try again.</p>
            </div>
          ) : (
          <form onSubmit={finishSignup} className="mt-5 space-y-3">
            <label htmlFor="sns-domain" className="block text-sm font-medium">Your gbam! handle <span className="font-normal text-ash-gray">(optional)</span></label>
            <div className="flex min-w-0 items-center rounded-xl border border-border bg-canvas focus-within:border-electric-iris">
              <input id="sns-domain" value={snsName} onChange={(event) => setSnsName(event.target.value)} placeholder="yourname" autoComplete="off" maxLength={20} className="min-h-12 min-w-0 flex-1 bg-transparent px-4 text-sm outline-none" />
              <span className="shrink-0 pr-4 text-sm text-ash-gray">@gbam.sol</span>
            </div>
            <p className="text-xs leading-5 text-ash-gray">Use 3–20 letters, numbers, hyphens, or underscores. This is your gbam! alias, not a paid or registered SNS name.</p>
            {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            <button type="submit" disabled={submitting || !solanaAddress} className="min-h-12 w-full rounded-full bg-electric-iris px-5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{submitting ? "Setting up…" : snsName.trim() ? "Claim handle and continue" : "Continue with a generated handle"}</button>
          </form>
          )}
        </section>
      </main>
      {loading && <PageLoadingOverlay />}
      </>
    );
  }

  if (!session?.wallet || !session.rate || !session.orders) {
    return (
      <WalletLoadingScreen
        message={error ?? "Loading your secure wallet…"}
        loading={!error}
        onRetry={error ? () => void refreshSession() : undefined}
      />
    );
  }

  return (
    <>
      <GbamApp
        initialData={{
          wallet: session.wallet,
          rate: session.rate,
          orders: session.orders,
          agentPasses: session.agentPasses ?? [],
          paymentRequests: session.paymentRequests ?? [],
          network: session.network,
          balanceStatus: session.balanceStatus,
          balanceError: session.balanceError,
          solBalance: session.solBalance,
        }}
        onSignOut={() => void logout()}
      />
    </>
  );
}

function WalletLoadingScreen({
  message,
  loading = true,
  onRetry,
}: {
  message: string;
  loading?: boolean;
  onRetry?: () => void;
}) {
  return (
    <main className="min-h-screen bg-canvas text-ink" aria-busy={loading}>
      <header className="mx-auto flex h-[76px] max-w-[1280px] items-center justify-between px-4 sm:px-6">
        <GbamLogo size={32} />
        <div className="h-10 w-10 animate-pulse rounded-full bg-subtle" />
      </header>
      <div className="mx-auto max-w-[760px] space-y-8 px-4 pb-12 pt-6 sm:px-6 sm:pt-10">
        <section className="space-y-4 rounded-[28px] bg-surface px-5 py-8 text-center sm:px-10 sm:py-12">
          {loading ? (
            <LoaderCircle className="mx-auto h-8 w-8 animate-spin text-electric-iris" aria-hidden="true" />
          ) : (
            <div className="mx-auto h-8 w-8 rounded-full bg-electric-iris/10" aria-hidden="true" />
          )}
          <p role={loading ? "status" : "alert"} className="mx-auto max-w-lg break-words text-sm text-ash-gray">{message}</p>
          {onRetry && <button type="button" onClick={onRetry} className="min-h-10 rounded-full bg-electric-iris px-5 text-sm font-medium text-white">Retry</button>}
          <div className="mx-auto mt-6 h-12 max-w-[300px] animate-pulse rounded-full bg-subtle" />
        </section>
        <section className="space-y-4">
          <div className="h-7 w-36 animate-pulse rounded-lg bg-subtle" />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="h-24 animate-pulse rounded-[24px] bg-surface" />
            <div className="h-24 animate-pulse rounded-[24px] bg-surface" />
          </div>
          <div className="space-y-px overflow-hidden rounded-[24px] bg-surface">
            <div className="h-[72px] animate-pulse bg-surface" />
            <div className="h-[72px] animate-pulse bg-surface" />
            <div className="h-[72px] animate-pulse bg-surface" />
          </div>
        </section>
      </div>
    </main>
  );
}

function PageLoadingOverlay() {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-canvas/35 p-4 backdrop-blur-[2px]" role="status" aria-live="polite">
      <div className="flex items-center gap-3 rounded-full border border-border bg-surface px-5 py-3 text-sm text-ink shadow-lg">
        <LoaderCircle className="h-4 w-4 animate-spin text-electric-iris" aria-hidden="true" />
        <span>Refreshing your wallet…</span>
      </div>
    </div>
  );
}
