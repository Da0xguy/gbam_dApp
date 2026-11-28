import { getSolanaNetworkConfig } from "./solana-network";
import { solanaRpc } from "./solana-rpc";
import { readStore, writeStore } from "./store";
import type { SolanaNetwork, WalletProfile } from "./types";

type LiveBalanceResult =
  | { network: SolanaNetwork; status: "live"; balances: { SOL: number; USDC: number; USDG: number } }
  | { network: SolanaNetwork; status: "unavailable"; error: string };

const BALANCE_CACHE_TTL_MS = 8_000;
const BALANCE_RPC_OPTIONS = { timeoutMs: 3_500, maxAttempts: 2, retryDelayMaxMs: 600 } as const;
const liveBalanceCache = new Map<string, { expiresAt: number; value: LiveBalanceResult }>();
const activeBalanceReads = new Map<string, Promise<LiveBalanceResult>>();

async function getSplBalance(rpcUrl: string, owner: string, mint?: string): Promise<number> {
  if (!mint) return 0;
  const result = await solanaRpc<{
    value: Array<{ account: { data: { parsed: { info: { tokenAmount: { uiAmountString?: string } } } } } }>;
  }>(rpcUrl, "gbam-balance", "getTokenAccountsByOwner", [owner, { mint }, { encoding: "jsonParsed", commitment: "confirmed" }], BALANCE_RPC_OPTIONS);
  return result.value.reduce((total, account) => {
    const amount = Number(account.account.data.parsed.info.tokenAmount.uiAmountString ?? 0);
    return total + (Number.isFinite(amount) ? amount : 0);
  }, 0);
}

async function readLiveWalletBalances(address: string): Promise<LiveBalanceResult> {
  const config = getSolanaNetworkConfig();
  try {
    if (!config.usdcMint) {
      throw new Error(`Set SOLANA_USDC_MINT_${config.network} to enable USDC balance lookup on ${config.network}.`);
    }
    const [lamports, usdc, usdg] = await Promise.all([
      solanaRpc<number>(config.rpcUrl, "gbam-balance", "getBalance", [address, { commitment: "confirmed" }], BALANCE_RPC_OPTIONS),
      getSplBalance(config.rpcUrl, address, config.usdcMint),
      getSplBalance(config.rpcUrl, address, config.usdgMint),
    ]);
    return {
      network: config.network,
      status: "live" as const,
      balances: { SOL: lamports / 1_000_000_000, USDC: usdc, USDG: usdg },
    };
  } catch (error) {
    return {
      network: config.network,
      status: "unavailable" as const,
      error: error instanceof Error ? error.message : "Could not read balances from Solana.",
    };
  }
}

export function getLiveWalletBalances(address: string) {
  const network = getSolanaNetworkConfig().network;
  const key = `${network}:${address}`;
  const cached = liveBalanceCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.value);

  const active = activeBalanceReads.get(key);
  if (active) return active;

  const request = readLiveWalletBalances(address).then((result) => {
    if (result.status === "live") {
      liveBalanceCache.set(key, { expiresAt: Date.now() + BALANCE_CACHE_TTL_MS, value: result });
    }
    return result;
  }).finally(() => activeBalanceReads.delete(key));
  activeBalanceReads.set(key, request);
  return request;
}

export async function withLiveBalances(wallet: WalletProfile) {
  const result = await getLiveWalletBalances(wallet.address);
  if (result.status === "live") {
    const observedAt = new Date().toISOString();
    const lastOnchainBalances = { ...result.balances, network: result.network, observedAt };
    const store = readStore();
    const storedWallet = store.wallets[wallet.handle];
    if (storedWallet?.address === wallet.address) {
      storedWallet.balances = { USDC: result.balances.USDC, USDG: result.balances.USDG };
      storedWallet.lastOnchainBalances = lastOnchainBalances;
      writeStore(store);
    }
    return {
      wallet: { ...wallet, balances: { USDC: result.balances.USDC, USDG: result.balances.USDG }, lastOnchainBalances },
      network: result.network,
      balanceStatus: "live" as const,
      solBalance: result.balances.SOL,
    };
  }

  const lastOnchainBalances = wallet.lastOnchainBalances;
  if (lastOnchainBalances?.network === result.network) {
    return {
      wallet: {
        ...wallet,
        balances: { USDC: lastOnchainBalances.USDC, USDG: lastOnchainBalances.USDG },
      },
      network: result.network,
      balanceStatus: "stale" as const,
      solBalance: lastOnchainBalances.SOL,
      balanceError: result.error,
    };
  }

  return {
    wallet,
    network: result.network,
    balanceStatus: "unavailable" as const,
    balanceError: result.error,
  };
}
