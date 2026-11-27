import type { RateInfo } from "./types";

const BUFFER_PCT = 0.8;
const FALLBACK_MID_RATE_NGN = 1625.0;
const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedRate: { value: RateInfo; expiresAt: number } | null = null;

export async function getNgnUsdRate(): Promise<RateInfo> {
  const now = Date.now();
  if (cachedRate && now < cachedRate.expiresAt) {
    return cachedRate.value;
  }

  let midRateNgn = FALLBACK_MID_RATE_NGN;
  let isLiveSource = false;
  let source = "Pyth / Reference NGN-USD Feed";

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    const response = await fetch("https://open.er-api.com/v6/latest/USD", {
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timeout);

    if (response.ok) {
      const data = (await response.json()) as {
        result?: string;
        rates?: Record<string, number>;
      };
      const ngn = data?.rates?.NGN;
      if (typeof ngn === "number" && Number.isFinite(ngn) && ngn > 500 && ngn < 10000) {
        midRateNgn = Number(ngn.toFixed(2));
        isLiveSource = true;
        source = "Open Exchange Rates (NGN/USD)";
      }
    }
  } catch {
    // Use resilient reference rate when external rate API is unreachable
  }

  const effectiveRateNgn = Number((midRateNgn * (1 - BUFFER_PCT / 100)).toFixed(2));
  const rateInfo: RateInfo = {
    source,
    midRateNgn,
    bufferPct: BUFFER_PCT,
    effectiveRateNgn,
    updatedAt: new Date().toISOString(),
    isLiveSource,
  };

  cachedRate = {
    value: rateInfo,
    expiresAt: now + CACHE_TTL_MS,
  };

  return rateInfo;
}

export function ngnToUsdc(amountNgn: number, effectiveRateNgn: number): number {
  if (!Number.isFinite(amountNgn) || amountNgn <= 0) return 0;
  return Number((amountNgn / effectiveRateNgn).toFixed(4));
}

export function usdcToNgn(amountUsdc: number, midRateNgn: number): number {
  if (!Number.isFinite(amountUsdc) || amountUsdc <= 0) return 0;
  return Number((amountUsdc * midRateNgn).toFixed(2));
}
