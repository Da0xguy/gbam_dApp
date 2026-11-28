import fs from "fs";
import path from "path";
import type {
  AgentPass,
  OrderRecord,
  PaymentRequest,
  StablecoinAsset,
  StoreSnapshot,
  WalletProfile,
} from "./types";

const DATA_DIR = path.resolve(process.cwd(), ".data");
const STORE_PATH = path.resolve(DATA_DIR, "gbam-store-v2.json");

function ensureStorePathSafe(): string {
  if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
    throw new Error("Invalid store path");
  }
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  return STORE_PATH;
}

function createInitialSnapshot(): StoreSnapshot {
  const now = Date.now();
  const iso = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();

  const wallets: Record<string, WalletProfile> = {
    "tunde@gbam.sol": {
      handle: "tunde@gbam.sol",
      snsSubdomain: "tunde.gbam.sol",
      displayName: "Tunde Adeyemi",
      email: "tunde@gbam.ng",
      address: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin",
      role: "consumer",
      signingMode: "embedded-google",
      balances: {
        USDC: 128.45,
        USDG: 24.0,
      },
      usdgAtaInitialized: true,
      merchantCommissionUsdc: 0,
      yieldApyPct: 4.65,
      provider: "Google (Privy Embedded)",
    },
    "ada@gbam.sol": {
      handle: "ada@gbam.sol",
      snsSubdomain: "ada.gbam.sol",
      displayName: "Ada Provision Store",
      email: "ada.store@gbam.ng",
      address: "4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T",
      role: "merchant",
      signingMode: "embedded-apple",
      balances: {
        USDC: 368.9,
        USDG: 50.0,
      },
      usdgAtaInitialized: true,
      merchantCommissionUsdc: 6.84,
      yieldApyPct: 4.65,
      provider: "Apple (Privy Embedded)",
    },
  };

  const orders: OrderRecord[] = [
    {
      id: "ord_seed_01",
      type: "receive",
      status: "success",
      accountHandle: "tunde@gbam.sol",
      counterparty: "amaka@gbam.sol",
      asset: "USDC",
      tokenProgram: "SPL Token",
      amountNgn: 81250,
      amountUsdc: 50.0,
      midRateNgn: 1625,
      rateNgnPerUsd: 1625,
      bufferPct: 0,
      rateSource: "Open Exchange Rates (NGN/USD)",
      feeSponsored: true,
      relayer: "Kora Relayer",
      routeLabel: "SNS Transfer · Solana",
      reference: "7bN2kR8vP3mQ9xL4wF6jC1hD5sT8yU2vW4zX6aB9cE",
      idempotencyKey: "gbam_seed_01",
      solanaSignature: "4uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofM2k9pLqR3sT8wX5yZ",
      note: "Diaspora family transfer",
      createdAt: iso(190),
      updatedAt: iso(190),
    },
    {
      id: "ord_seed_02",
      type: "airtime",
      status: "success",
      accountHandle: "tunde@gbam.sol",
      counterparty: "MTN · 0803 412 8890",
      asset: "USDC",
      tokenProgram: "SPL Token",
      amountNgn: 2000,
      amountUsdc: 1.2407,
      midRateNgn: 1625,
      rateNgnPerUsd: 1612.0,
      bufferPct: 0.8,
      rateSource: "Open Exchange Rates (NGN/USD)",
      feeSponsored: true,
      relayer: "Kora Relayer",
      routeLabel: "Paystack Bills (Sandbox)",
      reference: "9mP4xQ7rT2vW5zK8nL3cB6jF1hD4sG7yU2aE5wR8pM",
      idempotencyKey: "gbam_seed_02",
      solanaSignature: "2xN9kM4pQ7rT3vW6zL8cB5jF1hD4sG7yU2aE5wR8pM3nK",
      paystackReference: "PSK_SBX_8841209",
      paystackMode: "sandbox",
      carrier: "MTN",
      phoneNumber: "08034128890",
      createdAt: iso(85),
      updatedAt: iso(84),
    },
    {
      id: "ord_seed_03",
      type: "send",
      status: "success",
      accountHandle: "tunde@gbam.sol",
      counterparty: "saro@gbam.sol",
      asset: "USDG",
      tokenProgram: "Token-2022",
      amountNgn: 4500,
      amountUsdc: 2.7916,
      midRateNgn: 1625,
      rateNgnPerUsd: 1612.0,
      bufferPct: 0.8,
      rateSource: "Open Exchange Rates (NGN/USD)",
      feeSponsored: true,
      relayer: "Kora Relayer",
      routeLabel: "USDG → USDC via Jupiter",
      reference: "3kL8mN2pQ5rT9vW1zX4cB7jF6hD3sG8yU5aE2wR9pK",
      idempotencyKey: "gbam_seed_03",
      solanaSignature: "5vW1zX4cB7jF6hD3sG8yU5aE2wR9pK3kL8mN2pQ5rT9",
      note: "Iced latte & pastry via @gbam.sol",
      createdAt: iso(32),
      updatedAt: iso(32),
    },
    {
      id: "ord_seed_04",
      type: "airtime",
      status: "success",
      accountHandle: "ada@gbam.sol",
      counterparty: "AIRTEL · 0802 771 0432",
      asset: "USDC",
      tokenProgram: "SPL Token",
      amountNgn: 5000,
      amountUsdc: 3.1017,
      midRateNgn: 1625,
      rateNgnPerUsd: 1612.0,
      bufferPct: 0.8,
      rateSource: "Open Exchange Rates (NGN/USD)",
      feeSponsored: true,
      relayer: "Kora Relayer",
      routeLabel: "Paystack Bills (Sandbox)",
      reference: "6jF1hD4sG7yU2aE5wR8pM9mP4xQ7rT2vW5zK8nL3cB",
      idempotencyKey: "gbam_seed_04",
      solanaSignature: "3aE5wR8pM9mP4xQ7rT2vW5zK8nL3cB6jF1hD4sG7yU2",
      paystackReference: "PSK_SBX_8841990",
      paystackMode: "sandbox",
      carrier: "AIRTEL",
      phoneNumber: "08027710432",
      merchantCommissionNgn: 75,
      createdAt: iso(22),
      updatedAt: iso(21),
    },
  ];

  const agentPasses: AgentPass[] = [
    {
      id: "agp_01",
      name: "Daily Airtime & Data Agent",
      asset: "USDC",
      dailyLimitNgn: 15000,
      dailyLimitUsdc: 9.2308,
      spentTodayUsdc: 1.2407,
      status: "active",
      createdAt: iso(240),
    },
  ];

  const paymentRequests: PaymentRequest[] = [
    {
      id: "req_01",
      fromHandle: "chidi@gbam.sol",
      amountNgn: 12000,
      amountUsdc: 7.3846,
      asset: "USDC",
      note: "Weekend dinner split in Lekki",
      reference: "8rWvP3kN7tM2xQ4jL9fD6hC5bN8mK1pZ3vR7sT9wX",
      status: "pending",
      createdAt: iso(45),
    },
  ];

  return { wallets, orders, agentPasses, paymentRequests };
}

export function readStore(): StoreSnapshot {
  const filePath = ensureStorePathSafe();
  if (!fs.existsSync(filePath)) {
    const initial = createInitialSnapshot();
    writeStore(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(filePath, "utf-8");
    const parsed = JSON.parse(raw) as StoreSnapshot;
    if (
      !parsed ||
      !parsed.wallets ||
      !Array.isArray(parsed.orders) ||
      !Array.isArray(parsed.agentPasses) ||
      !Array.isArray(parsed.paymentRequests)
    ) {
      throw new Error("Invalid store shape");
    }
    parsed.authAccounts ??= {};
    parsed.onchainCursors ??= {};
    return parsed;
  } catch {
    const initial = createInitialSnapshot();
    writeStore(initial);
    return initial;
  }
}

export function writeStore(snapshot: StoreSnapshot): void {
  const filePath = ensureStorePathSafe();
  const tempPath = `${filePath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(snapshot, null, 2), "utf-8");
  fs.renameSync(tempPath, filePath);
}

export function getWallet(handle: string): WalletProfile {
  const store = readStore();
  return store.wallets[handle] ?? store.wallets["tunde@gbam.sol"];
}

export function getTotalStablecoinBalance(wallet: WalletProfile, filterAsset?: StablecoinAsset): number {
  if (filterAsset) {
    return Number((wallet.balances[filterAsset] ?? 0).toFixed(4));
  }
  return Number(((wallet.balances.USDC ?? 0) + (wallet.balances.USDG ?? 0)).toFixed(4));
}
