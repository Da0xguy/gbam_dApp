import type { SolanaNetwork } from "./types";

export type { SolanaNetwork } from "./types";

function readNetwork(value: string | undefined): SolanaNetwork {
  const network = value?.trim().toLowerCase();
  if (network === "mainnet" || network === "devnet" || network === "testnet") return network;
  return "devnet";
}

export const SOLANA_NETWORK = readNetwork(process.env.SOLANA_NETWORK);

const NETWORK_SETTINGS: Record<SolanaNetwork, { rpc: string; usdcMint?: string; usdgMint?: string }> = {
  mainnet: {
    rpc: "https://api.mainnet.solana.com",
    usdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    usdgMint: "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
  },
  devnet: {
    rpc: "https://api.devnet.solana.com",
    usdcMint: "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
    usdgMint: "4F6PM96JJxngmHnZLBh9n58RH4aTVNWvDs2nuwrT5BP7",
  },
  testnet: { rpc: "https://api.testnet.solana.com" },
};

export function getSolanaNetworkConfig() {
  const suffix = SOLANA_NETWORK;
  const settings = NETWORK_SETTINGS[suffix];
  return {
    network: suffix,
    rpcUrl: process.env[`SOLANA_RPC_URL_${suffix}`]?.trim() || settings.rpc,
    usdcMint: process.env[`SOLANA_USDC_MINT_${suffix}`]?.trim() || settings.usdcMint,
    usdgMint: process.env[`SOLANA_USDG_MINT_${suffix}`]?.trim() || settings.usdgMint,
  };
}
