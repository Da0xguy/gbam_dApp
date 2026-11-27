import { redirect } from "next/navigation";
import { LandingExperience } from "@/components/LandingExperience";
import { getNgnUsdRate } from "@/lib/rate";

export const dynamic = "force-dynamic";

export default async function LandingPage({
  searchParams,
}: {
  searchParams: Promise<{ pay?: string }>;
}) {
  const params = await searchParams;
  if (params.pay) {
    redirect(`/app?pay=${encodeURIComponent(params.pay)}`);
  }

  const rate = await getNgnUsdRate();
  return <LandingExperience liveNgnRate={rate.midRateNgn} />;
}
