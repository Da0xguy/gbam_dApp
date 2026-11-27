import { GbamApp } from "@/components/GbamApp";
import { getNgnUsdRate } from "@/lib/rate";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const store = readStore();
  const wallet = store.wallets["tunde@gbam.sol"];
  const rate = await getNgnUsdRate();
  const orders = store.orders
    .filter((o) => o.accountHandle === wallet.handle)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return (
    <GbamApp
      initialData={{
        wallet,
        rate,
        orders,
        agentPasses: store.agentPasses,
        paymentRequests: store.paymentRequests,
      }}
    />
  );
}
