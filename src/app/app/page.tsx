import { PrivyApp } from "@/components/PrivyApp";
import { SOLANA_NETWORK } from "@/lib/solana-network";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  return <PrivyApp network={SOLANA_NETWORK} />;
}
