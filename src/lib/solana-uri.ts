import type { StablecoinAsset } from "./types";

export const SOLANA_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOLANA_USDG_MINT = "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnR5d4x9z2k";
export const GBAM_TREASURY_ADDRESS = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";

export function getMintForAsset(asset: StablecoinAsset): string {
  return asset === "USDG" ? SOLANA_USDG_MINT : SOLANA_USDC_MINT;
}

export function getTokenProgramForAsset(asset: StablecoinAsset): "SPL Token" | "Token-2022" {
  return asset === "USDG" ? "Token-2022" : "SPL Token";
}

export function buildSolanaPayUrl(params: {
  recipient: string;
  amount?: number;
  asset?: StablecoinAsset;
  reference: string;
  label?: string;
  message?: string;
  memo?: string;
}): string {
  const query = new URLSearchParams();
  if (params.amount && params.amount > 0) {
    query.set("amount", params.amount.toFixed(4));
  }
  query.set("spl-token", getMintForAsset(params.asset ?? "USDC"));
  query.set("reference", params.reference);
  query.set("label", params.label ?? "gbam");
  if (params.message) query.set("message", params.message);
  if (params.memo) query.set("memo", params.memo);
  return `solana:${params.recipient}?${query.toString()}`;
}
