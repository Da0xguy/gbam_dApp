import { NextResponse } from "next/server";
import { getAuthenticatedAccount } from "@/lib/privy-server";
import { getSolanaNetworkConfig } from "@/lib/solana-network";
import { getTreasuryPublicAddresses } from "@/lib/treasury-program";
import type { StablecoinAsset } from "@/lib/types";

export async function GET(request: Request) {
  if (!(await getAuthenticatedAccount(request))) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const network = getSolanaNetworkConfig().network;
  const asset: StablecoinAsset = new URL(request.url).searchParams.get("asset") === "USDG" ? "USDG" : "USDC";
  try {
    return NextResponse.json({ network, asset, ...await getTreasuryPublicAddresses(asset) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not read treasury configuration." }, { status: 503 });
  }
}
