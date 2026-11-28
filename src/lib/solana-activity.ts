import { assetToNgn, getAssetRateNgn, getNgnUsdRate } from "@/lib/rate";
import { readStore, writeStore } from "@/lib/store";
import type { OrderRecord, RateInfo, StablecoinAsset, WalletProfile } from "@/lib/types";
import { getSolanaNetworkConfig } from "@/lib/solana-network";
import { solanaRpc } from "@/lib/solana-rpc";

type SignatureInfo = { signature: string; err: unknown; blockTime?: number | null };
type TokenBalance = {
  accountIndex: number;
  mint: string;
  owner?: string;
  uiTokenAmount: { amount: string; decimals: number };
};
type ParsedTransaction = {
  slot: number;
  blockTime?: number | null;
  transaction: { message: { accountKeys: Array<string | { pubkey: string }> } };
  meta: {
    err: unknown;
    preTokenBalances?: TokenBalance[];
    postTokenBalances?: TokenBalance[];
  } | null;
};

async function readTransactionSignatures(rpcUrl: string, address: string, until?: string) {
  const config = until ? { limit: 100, until, commitment: "confirmed" } : { limit: 100, commitment: "confirmed" };
  return solanaRpc<SignatureInfo[]>(rpcUrl, "gbam-activity", "getSignaturesForAddress", [address, config]);
}

async function readOwnedTokenAccounts(rpcUrl: string, wallet: string, mint?: string): Promise<string[]> {
  if (!mint) return [];
  const result = await solanaRpc<{ value: Array<{ pubkey: string }> }>(rpcUrl, "gbam-activity", "getTokenAccountsByOwner", [
    wallet,
    { mint },
    { encoding: "jsonParsed", commitment: "confirmed" },
  ]);
  return result.value.map((account) => account.pubkey);
}

async function mapWithConcurrency<T, U>(values: T[], concurrency: number, fn: (value: T) => Promise<U>): Promise<U[]> {
  const results = new Array<U>(values.length);
  let nextIndex = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, async () => {
    while (nextIndex < values.length) {
      const index = nextIndex++;
      results[index] = await fn(values[index]);
    }
  }));
  return results;
}

function accountKeyAt(transaction: ParsedTransaction, accountIndex: number): string | undefined {
  const value = transaction.transaction.message.accountKeys[accountIndex];
  return typeof value === "string" ? value : value?.pubkey;
}

function tokenBalanceChanges(transaction: ParsedTransaction, wallet: string, tokenAccounts: Set<string>) {
  const changes = new Map<string, { delta: bigint; decimals: number; owners: Map<string, bigint> }>();
  const meta = transaction.meta;
  if (!meta) return changes;
  const collect = (balances: TokenBalance[] | undefined, multiplier: 1n | -1n) => {
    for (const balance of balances ?? []) {
      const owner = balance.owner ?? (tokenAccounts.has(accountKeyAt(transaction, balance.accountIndex) ?? "") ? wallet : undefined);
      const amount = BigInt(balance.uiTokenAmount.amount) * multiplier;
      let entry = changes.get(balance.mint);
      if (!entry) {
        entry = { delta: 0n, decimals: balance.uiTokenAmount.decimals, owners: new Map() };
        changes.set(balance.mint, entry);
      }
      entry.delta += amount;
      if (owner) entry.owners.set(owner, (entry.owners.get(owner) ?? 0n) + amount);
    }
  };
  collect(meta.preTokenBalances, -1n);
  collect(meta.postTokenBalances, 1n);
  for (const entry of changes.values()) {
    // A token balance may be missing its `owner` in some RPC responses. Only
    // count the delta for our wallet when its owner or token account is known.
    if (entry.owners.has(wallet)) {
      const ownDelta = entry.owners.get(wallet) ?? 0n;
      entry.delta = ownDelta;
    } else {
      entry.delta = 0n;
    }
  }
  return changes;
}

function toOrderRecord(args: {
  wallet: WalletProfile;
  asset: StablecoinAsset;
  mint: string;
  signature: string;
  amount: number;
  timestamp: number;
  rate: RateInfo;
}): OrderRecord {
  const incoming = args.amount > 0;
  const amount = Math.abs(args.amount);
  const now = new Date(args.timestamp * 1_000).toISOString();
  return {
    id: `chain_${getSolanaNetworkConfig().network}_${args.signature}_${args.mint}`,
    type: incoming ? "receive" : "send",
    status: "success",
    accountHandle: args.wallet.handle,
    counterparty: "External Solana wallet",
    asset: args.asset,
    tokenProgram: args.asset === "USDG" ? "Token-2022" : "SPL Token",
    amountNgn: assetToNgn(amount, args.rate, args.asset),
    amountUsdc: amount,
    midRateNgn: args.rate.midRateNgn,
    rateNgnPerUsd: getAssetRateNgn(args.rate, args.asset),
    bufferPct: 0,
    rateSource: `On-chain transfer · ${args.rate.cryptoSource ?? args.rate.source}`,
    feeSponsored: false,
    relayer: "Solana network",
    routeLabel: incoming ? `Received ${args.asset} on Solana` : `Sent ${args.asset} on Solana`,
    reference: args.signature,
    idempotencyKey: `onchain:${getSolanaNetworkConfig().network}:${args.signature}:${args.mint}`,
    solanaSignature: args.signature,
    solanaNetwork: getSolanaNetworkConfig().network,
    note: `Confirmed on-chain transfer · ${args.mint}`,
    createdAt: now,
    updatedAt: now,
  };
}

async function getParsedTransaction(rpcUrl: string, signature: string) {
  return solanaRpc<ParsedTransaction | null>(rpcUrl, "gbam-activity", "getTransaction", [signature, {
    commitment: "confirmed",
    encoding: "jsonParsed",
    maxSupportedTransactionVersion: 0,
  }]);
}

async function parseWalletTransaction(wallet: WalletProfile, signature: string, tokenAccounts: Set<string>, rate?: RateInfo): Promise<OrderRecord[]> {
  const config = getSolanaNetworkConfig();
  const transaction = await getParsedTransaction(config.rpcUrl, signature);
  if (!transaction || !transaction.meta || transaction.meta.err) return [];
  const changes = tokenBalanceChanges(transaction, wallet.address, tokenAccounts);
  const assets: Array<[string | undefined, StablecoinAsset]> = [
    [config.usdcMint, "USDC"],
    [config.usdgMint, "USDG"],
  ];
  const relevant = assets.flatMap(([mint, asset]) => {
    const change = mint ? changes.get(mint) : undefined;
    if (!mint || !change || change.delta === 0n || !change.owners.has(wallet.address)) return [];
    const scale = 10 ** change.decimals;
    return [{ mint, asset, amount: Number(change.delta) / scale }];
  });
  if (!relevant.length) return [];

  const timestamp = transaction.blockTime ?? Math.floor(Date.now() / 1_000);
  const marketRate = rate ?? (await getNgnUsdRate());
  return relevant.map((item) => toOrderRecord({
      wallet,
      ...item,
      signature,
      timestamp,
      rate: marketRate,
    }));
}

function persistOrders(orders: OrderRecord[]) {
  if (!orders.length) return 0;
  const store = readStore();
  const existing = new Set(store.orders.map((order) => order.idempotencyKey));
  const fresh = orders.filter((order) => !existing.has(order.idempotencyKey));
  if (fresh.length) {
    store.orders.unshift(...fresh);
    writeStore(store);
  }
  return fresh.length;
}

const ACTIVITY_SYNC_COOLDOWN_MS = 20_000;
const activitySyncStarted = new Map<string, number>();
const activeActivitySyncs = new Map<string, Promise<{ synced: number }>>();

export function syncWalletOnchainActivity(handle: string) {
  const key = `${getSolanaNetworkConfig().network}:${handle}`;
  const active = activeActivitySyncs.get(key);
  if (active) return active;

  const now = Date.now();
  if (now - (activitySyncStarted.get(key) ?? 0) < ACTIVITY_SYNC_COOLDOWN_MS) {
    return Promise.resolve({ synced: 0 });
  }

  activitySyncStarted.set(key, now);
  const sync = syncWalletOnchainActivityNow(handle).finally(() => activeActivitySyncs.delete(key));
  activeActivitySyncs.set(key, sync);
  return sync;
}

async function syncWalletOnchainActivityNow(handle: string) {
  const config = getSolanaNetworkConfig();
  const initialStore = readStore();
  const wallet = initialStore.wallets[handle];
  if (!wallet) return { synced: 0 };

  try {
    const tokenAccounts = new Set<string>();
    const accountLists = await Promise.all([
      readOwnedTokenAccounts(config.rpcUrl, wallet.address, config.usdcMint),
      readOwnedTokenAccounts(config.rpcUrl, wallet.address, config.usdgMint),
    ]);
    for (const account of accountLists.flat()) tokenAccounts.add(account);
    const watchedAddresses = [...new Set([wallet.address, ...tokenAccounts])];
    const signaturesByAddress = await Promise.all(watchedAddresses.map(async (address) => {
      const store = readStore();
      const cursorKey = `${config.network}:${wallet.address}:${address}`;
      return { address, cursorKey, signatures: await readTransactionSignatures(config.rpcUrl, address, store.onchainCursors?.[cursorKey]) };
    }));
    const signatureMap = new Map<string, SignatureInfo>();
    for (const entry of signaturesByAddress) {
      for (const info of entry.signatures) if (!info.err) signatureMap.set(info.signature, info);
    }
    const signatures = [...signatureMap.values()];
    const rate = signatures.length ? await getNgnUsdRate() : null;
    const parsedOrders = rate
      ? await mapWithConcurrency(signatures, 2, (info) => parseWalletTransaction(wallet, info.signature, tokenAccounts, rate))
      : [];
    const synced = persistOrders(parsedOrders.flat());
    const store = readStore();
    store.onchainCursors ??= {};
    for (const entry of signaturesByAddress) {
      if (entry.signatures[0]) store.onchainCursors[entry.cursorKey] = entry.signatures[0].signature;
    }
    writeStore(store);
    return { synced };
  } catch {
    // History sync is best-effort so an indexer/RPC issue never blocks sign-in
    // or prevents the balance endpoint from returning its current result.
    return { synced: 0 };
  }
}

export async function ingestWalletActivityForSignature(handle: string, signature: string) {
  const config = getSolanaNetworkConfig();
  const store = readStore();
  const wallet = store.wallets[handle];
  if (!wallet) return false;
  const tokenAccounts = new Set([
    ...(await readOwnedTokenAccounts(config.rpcUrl, wallet.address, config.usdcMint)),
    ...(await readOwnedTokenAccounts(config.rpcUrl, wallet.address, config.usdgMint)),
  ]);
  const orders = await parseWalletTransaction(wallet, signature, tokenAccounts);
  return persistOrders(orders) > 0;
}
