import fs from "fs";
import path from "path";
import type { StablecoinAsset, StoreSnapshot, WalletProfile } from "./types";

const DATA_DIR = path.resolve(process.env.GBAM_DATA_DIR?.trim() || path.join(process.cwd(), ".data"));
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
  return { wallets: {}, orders: [], agentPasses: [], paymentRequests: [], authAccounts: {}, onchainCursors: {} };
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
    const demoWallets = new Map([
      ["tunde@gbam.sol", "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin"],
      ["ada@gbam.sol", "4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T"],
    ]);
    const linkedHandles = new Set(Object.values(parsed.authAccounts).map((account) => account.handle));
    const originalCounts = {
      orders: parsed.orders.length,
      agentPasses: parsed.agentPasses.length,
      paymentRequests: parsed.paymentRequests.length,
      wallets: Object.keys(parsed.wallets).length,
    };
    parsed.orders = parsed.orders.filter((order) => !order.id.startsWith("ord_seed_"));
    parsed.agentPasses = parsed.agentPasses.filter((pass) => pass.id !== "agp_01");
    parsed.paymentRequests = parsed.paymentRequests.filter((item) => item.id !== "req_01");
    for (const [handle, address] of demoWallets) {
      if (parsed.wallets[handle]?.address === address && !linkedHandles.has(handle)) {
        delete parsed.wallets[handle];
      }
    }
    if (
      parsed.orders.length !== originalCounts.orders ||
      parsed.agentPasses.length !== originalCounts.agentPasses ||
      parsed.paymentRequests.length !== originalCounts.paymentRequests ||
      Object.keys(parsed.wallets).length !== originalCounts.wallets
    ) {
      writeStore(parsed);
    }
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

export function getTotalStablecoinBalance(wallet: WalletProfile, filterAsset?: StablecoinAsset): number {
  if (filterAsset) {
    return Number((wallet.balances[filterAsset] ?? 0).toFixed(4));
  }
  return Number(((wallet.balances.USDC ?? 0) + (wallet.balances.USDG ?? 0)).toFixed(4));
}
