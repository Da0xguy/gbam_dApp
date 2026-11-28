import type { WalletProfile, SnsResolution } from "@/lib/types";
import { readStore } from "@/lib/store";

export function normalizeGbamHandle(input: string): string | null {
  const value = input.trim().toLowerCase().replace(/^@/, "");
  const name = value.endsWith("@gbam.sol") ? value.slice(0, -"@gbam.sol".length) : value;
  if (!/^[a-z0-9](?:[a-z0-9_-]{1,18}[a-z0-9])$/.test(name)) return null;
  return `${name}@gbam.sol`;
}

export function isGbamHandleAvailable(handle: string, wallets: Record<string, WalletProfile>, exceptStoreKey?: string) {
  const normalized = handle.toLowerCase();
  return !Object.entries(wallets).some(([key, wallet]) =>
    key !== exceptStoreKey &&
    [wallet.publicHandle, wallet.handle].some((candidate) => candidate?.toLowerCase() === normalized)
  );
}

export async function resolveGbamHandleOrSns(input: string): Promise<SnsResolution | null> {
  const handle = normalizeGbamHandle(input);
  if (handle) {
    const store = readStore();
    const wallet = Object.values(store.wallets).find((profile) =>
      [profile.publicHandle, profile.handle].some((candidate) => candidate?.toLowerCase() === handle)
    );
    if (wallet) {
      return {
        domain: handle,
        subdomain: handle.slice(0, -"@gbam.sol".length),
        address: wallet.address,
        ownerLabel: wallet.displayName || handle,
        preferredAsset: "USDC",
        verified: true,
        source: "directory",
      };
    }
    // gbam handles are app aliases. Do not send a missing alias to the SNS
    // proxy as if it were a registered on-chain name.
    return null;
  }

  const { resolveSnsOrAddress } = await import("@/lib/solana");
  return resolveSnsOrAddress(input);
}
