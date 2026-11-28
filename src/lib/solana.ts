import { Keypair, PublicKey } from "@solana/web3.js";
import {
  buildSolanaPayUrl,
  GBAM_TREASURY_ADDRESS,
  getMintForAsset,
  getTokenProgramForAsset,
  SOLANA_USDC_MINT,
  SOLANA_USDG_MINT,
} from "./solana-uri";
import type { SnsResolution, StablecoinAsset } from "./types";

export {
  buildSolanaPayUrl,
  GBAM_TREASURY_ADDRESS,
  getMintForAsset,
  getTokenProgramForAsset,
  SOLANA_USDC_MINT,
  SOLANA_USDG_MINT,
};

export interface KnownSnsEntry {
  handle: string;
  subdomain: string;
  address: string;
  ownerLabel: string;
  preferredAsset: StablecoinAsset;
}

export const KNOWN_SNS_DIRECTORY: KnownSnsEntry[] = [];

export function isValidSolanaAddress(value: string): boolean {
  try {
    const pk = new PublicKey(value.trim());
    return pk.toBase58().length >= 32;
  } catch {
    return false;
  }
}

export async function generatePaymentReference(): Promise<string> {
  const kp = await Keypair.generate();
  return kp.publicKey.toBase58();
}

export async function resolveSnsOrAddress(rawInput: string): Promise<SnsResolution | null> {
  const trimmed = rawInput.trim().toLowerCase();
  if (!trimmed) return null;

  // Raw base58 Solana address check
  if (!trimmed.includes("@") && !trimmed.includes(".") && isValidSolanaAddress(rawInput.trim())) {
    return {
      domain: rawInput.trim(),
      subdomain: rawInput.trim(),
      address: rawInput.trim(),
      ownerLabel: "Solana Address",
      preferredAsset: "USDC",
      verified: true,
      source: "raw-address",
    };
  }

  // Native SNS names use the top-level .sol domain. Keep the app's existing
  // @gbam.sol aliases separate; those resolve as subdomains of gbam.sol.
  const nativeSnsName = trimmed.endsWith(".sol") && !trimmed.endsWith(".gbam.sol") && !trimmed.includes("@");
  if (nativeSnsName) {
    const domain = trimmed.replace(/\.sol$/, "");
    if (!domain || /[^a-z0-9_-]/.test(domain)) return null;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2500);
      const res = await fetch(
        `https://sns-sdk-proxy.bonfida.workers.dev/resolve/${encodeURIComponent(trimmed)}`,
        { signal: controller.signal, cache: "no-store" }
      );
      clearTimeout(timeout);
      if (res.ok) {
        const payload = (await res.json()) as { s?: string; result?: string };
        if (payload.s === "ok" && payload.result && isValidSolanaAddress(payload.result)) {
          return {
            domain: trimmed,
            subdomain: trimmed,
            address: payload.result,
            ownerLabel: trimmed,
            preferredAsset: "USDC",
            verified: true,
            source: "sns-rpc",
          };
        }
      }
    } catch {
      // SNS lookup is optional during signup; the user can retry.
    }
    return null;
  }

  // Normalize app aliases: "ada", "ada@gbam.sol", "ada.gbam.sol", or "@ada".
  const cleanName = trimmed
    .replace(/^@/, "")
    .replace(/@gbam\.sol$/, "")
    .replace(/\.gbam\.sol$/, "")
    .replace(/\.sns$/, "")
    .replace(/\.sol$/, "");

  if (!cleanName || /[^a-z0-9_-]/.test(cleanName)) {
    return null;
  }

  const normalizedHandle = `${cleanName}@gbam.sol`;
  const normalizedSubdomain = `${cleanName}.gbam.sol`;

  const known = KNOWN_SNS_DIRECTORY.find(
    (item) => item.handle === normalizedHandle || item.subdomain === normalizedSubdomain
  );
  if (known) {
    return {
      domain: known.handle,
      subdomain: known.subdomain,
      address: known.address,
      ownerLabel: known.ownerLabel,
      preferredAsset: known.preferredAsset,
      verified: true,
      source: "directory",
    };
  }

  // Live SNS proxy lookup for arbitrary .sol / .gbam.sol names
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(
      `https://sns-sdk-proxy.bonfida.workers.dev/resolve/${encodeURIComponent(normalizedSubdomain)}`,
      { signal: controller.signal, cache: "no-store" }
    );
    clearTimeout(timeout);
    if (res.ok) {
      const payload = (await res.json()) as { s?: string; result?: string };
      if (payload.s === "ok" && payload.result && isValidSolanaAddress(payload.result)) {
        return {
          domain: normalizedHandle,
          subdomain: normalizedSubdomain,
          address: payload.result,
          ownerLabel: normalizedHandle,
          preferredAsset: "USDC",
          verified: true,
          source: "sns-rpc",
        };
      }
    }
  } catch {
    // Unreachable
  }

  return null;
}

