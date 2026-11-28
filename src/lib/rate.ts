import type { RateInfo, StablecoinAsset } from "./types";

const BUFFER_PCT = 0.8;
const CACHE_TTL_MS = 60 * 1000;
const STALE_CACHE_TTL_MS = 15 * 60 * 1000;
const FAILED_REFRESH_TTL_MS = 15 * 1000;
const REQUEST_TIMEOUT_MS = 2500;
const FALLBACK_USD_PRICE = 1;

type CachedRate = { value: RateInfo; expiresAt: number; cachedAt: number };
let cachedRate: CachedRate | null = null;
let activeRateRequest: Promise<RateInfo> | null = null;

async function fetchJson<T>(url: string, headers?: HeadersInit): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers,
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`Rate provider returned HTTP ${response.status}`);
    return (await response.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchFxRate(): Promise<{ rate: number; source: string; updatedAt: string } | null> {
  const twelveDataKey = process.env.TWELVE_DATA_API_KEY?.trim();
  if (twelveDataKey) {
    try {
      const url = new URL("https://api.twelvedata.com/exchange_rate");
      url.searchParams.set("symbol", "USD/NGN");
      url.searchParams.set("apikey", twelveDataKey);
      const data = await fetchJson<{
        rate?: number | string;
        timestamp?: number;
        code?: number;
        status?: string;
      }>(url.toString());
      const rate = Number(data.rate);
      if (Number.isFinite(rate) && rate > 500 && rate < 10000) {
        return {
          rate,
          source: "Twelve Data USD/NGN",
          updatedAt: data.timestamp ? new Date(data.timestamp * 1000).toISOString() : new Date().toISOString(),
        };
      }
    } catch {
      // The public reference feed below remains available as an FX-only fallback.
    }
  }

  try {
    const data = await fetchJson<{
      result?: string;
      time_last_update_utc?: string;
      rates?: Record<string, number>;
    }>("https://open.er-api.com/v6/latest/USD");
    const rate = data.rates?.NGN;
    if (data.result === "success" && typeof rate === "number" && rate > 500 && rate < 10000) {
      const parsedUpdate = data.time_last_update_utc ? new Date(data.time_last_update_utc) : null;
      return {
        rate,
        source: "ExchangeRate-API USD/NGN reference",
        updatedAt: parsedUpdate && Number.isFinite(parsedUpdate.getTime()) ? parsedUpdate.toISOString() : new Date().toISOString(),
      };
    }
  } catch {
    // Return null so callers can see the FX feed is unavailable instead of receiving a made-up rate.
  }
  return null;
}

async function fetchStablecoinPrices(): Promise<{
  usdcUsd: number;
  usdgUsd: number;
  updatedAt: string;
  source: string;
} | null> {
  try {
    const url = new URL("https://api.coingecko.com/api/v3/simple/price");
    url.searchParams.set("ids", "usd-coin,global-dollar");
    url.searchParams.set("vs_currencies", "usd");
    url.searchParams.set("include_last_updated_at", "true");
    const apiKey = process.env.COINGECKO_API_KEY?.trim();
    const data = await fetchJson<Record<string, { usd?: number; last_updated_at?: number }>>(
      url.toString(),
      apiKey ? { "x-cg-demo-api-key": apiKey } : undefined
    );
    const usdcUsd = data["usd-coin"]?.usd;
    const usdgUsd = data["global-dollar"]?.usd;
    if (
      typeof usdcUsd !== "number" || !Number.isFinite(usdcUsd) || usdcUsd <= 0 ||
      typeof usdgUsd !== "number" || !Number.isFinite(usdgUsd) || usdgUsd <= 0
    ) return null;

    const timestamps = [data["usd-coin"]?.last_updated_at, data["global-dollar"]?.last_updated_at]
      .filter((value): value is number => typeof value === "number");
    return {
      usdcUsd,
      usdgUsd,
      updatedAt: timestamps.length ? new Date(Math.min(...timestamps) * 1000).toISOString() : new Date().toISOString(),
      source: "CoinGecko stablecoin market prices",
    };
  } catch {
    return null;
  }
}

export async function getNgnUsdRate(): Promise<RateInfo> {
  const now = Date.now();
  if (cachedRate && now < cachedRate.expiresAt) return cachedRate.value;
  if (activeRateRequest) return activeRateRequest;

  const request = (async () => {
    const previous = cachedRate;
    const [fx, crypto] = await Promise.all([fetchFxRate(), fetchStablecoinPrices()]);
    if (!fx && previous && now - previous.cachedAt < STALE_CACHE_TTL_MS) {
      const staleRate: RateInfo = {
        ...previous.value,
        source: previous.value.source.startsWith("Cached ·")
          ? previous.value.source
          : `Cached · ${previous.value.source}`,
        isLiveSource: false,
      };
      cachedRate = { value: staleRate, expiresAt: now + FAILED_REFRESH_TTL_MS, cachedAt: previous.cachedAt };
      return staleRate;
    }

    const midRateNgn = fx?.rate ? Number(fx.rate.toFixed(4)) : 0;
    const usdcPriceUsd = crypto?.usdcUsd ?? FALLBACK_USD_PRICE;
    const usdgPriceUsd = crypto?.usdgUsd ?? FALLBACK_USD_PRICE;
    const usdcRateNgn = midRateNgn ? Number((midRateNgn * usdcPriceUsd).toFixed(4)) : 0;
    const usdgRateNgn = midRateNgn ? Number((midRateNgn * usdgPriceUsd).toFixed(4)) : 0;
    const rateInfo: RateInfo = {
      source: fx?.source ?? "USD/NGN FX feed unavailable",
      midRateNgn,
      bufferPct: BUFFER_PCT,
      effectiveRateNgn: midRateNgn ? Number((midRateNgn * (1 - BUFFER_PCT / 100)).toFixed(4)) : 0,
      updatedAt: fx?.updatedAt ?? new Date(now).toISOString(),
      isLiveSource: Boolean(fx),
      usdcPriceUsd,
      usdgPriceUsd,
      usdcRateNgn,
      usdgRateNgn,
      cryptoSource: crypto?.source ?? "Stablecoin USD market feed unavailable; $1 peg reference used",
      cryptoUpdatedAt: crypto?.updatedAt,
    };

    // Keep the last good value briefly when a feed is down, but never treat it as live.
    cachedRate = { value: rateInfo, expiresAt: now + CACHE_TTL_MS, cachedAt: now };
    return rateInfo;
  })();

  activeRateRequest = request;
  try {
    return await request;
  } finally {
    if (activeRateRequest === request) activeRateRequest = null;
  }
}

export function getAssetRateNgn(rate: RateInfo, asset: StablecoinAsset, withBuffer = false): number {
  const marketRate = asset === "USDG" ? rate.usdgRateNgn : rate.usdcRateNgn;
  const fallbackRate = rate.midRateNgn;
  const base = typeof marketRate === "number" && marketRate > 0 ? marketRate : fallbackRate;
  if (!Number.isFinite(base) || base <= 0) return 0;
  return Number((base * (withBuffer ? 1 - rate.bufferPct / 100 : 1)).toFixed(4));
}

/** Customer onramp rate: the embedded spread increases NGN per stablecoin. */
export function getOnrampRateNgn(rate: RateInfo, asset: StablecoinAsset): number {
  const marketRate = getAssetRateNgn(rate, asset);
  if (marketRate <= 0) return 0;
  return Number((marketRate * (1 + rate.bufferPct / 100)).toFixed(4));
}

export function quoteOnramp(amountNgn: number, rate: RateInfo, asset: StablecoinAsset) {
  const marketRateNgn = getAssetRateNgn(rate, asset);
  const customerRateNgn = getOnrampRateNgn(rate, asset);
  if (!Number.isFinite(amountNgn) || amountNgn <= 0 || marketRateNgn <= 0 || customerRateNgn <= 0) {
    return { amountUsdc: 0, spreadUsdc: 0, treasuryAmountUsdc: 0, rateNgnPerUsd: customerRateNgn };
  }

  const treasuryUnits = Math.round((amountNgn / marketRateNgn) * 1_000_000);
  const customerUnits = Math.min(treasuryUnits, Math.round((amountNgn / customerRateNgn) * 1_000_000));
  const spreadUnits = treasuryUnits - customerUnits;
  return {
    amountUsdc: customerUnits / 1_000_000,
    spreadUsdc: spreadUnits / 1_000_000,
    treasuryAmountUsdc: treasuryUnits / 1_000_000,
    rateNgnPerUsd: customerRateNgn,
  };
}

export function ngnToAsset(amountNgn: number, rate: RateInfo, asset: StablecoinAsset, withBuffer = false): number {
  const assetRateNgn = getAssetRateNgn(rate, asset, withBuffer);
  if (!Number.isFinite(amountNgn) || amountNgn <= 0 || assetRateNgn <= 0) return 0;
  return Number((amountNgn / assetRateNgn).toFixed(4));
}

export function assetToNgn(amount: number, rate: RateInfo, asset: StablecoinAsset): number {
  const assetRateNgn = getAssetRateNgn(rate, asset);
  if (!Number.isFinite(amount) || amount <= 0 || assetRateNgn <= 0) return 0;
  return Number((amount * assetRateNgn).toFixed(2));
}

/** Kept for legacy call sites; new asset-aware flows should use ngnToAsset. */
export function ngnToUsdc(amountNgn: number, effectiveRateNgn: number): number {
  if (!Number.isFinite(amountNgn) || amountNgn <= 0 || !Number.isFinite(effectiveRateNgn) || effectiveRateNgn <= 0) return 0;
  return Number((amountNgn / effectiveRateNgn).toFixed(4));
}

/** Kept for legacy call sites; new asset-aware balance flows should use assetToNgn. */
export function usdcToNgn(amountUsdc: number, midRateNgn: number): number {
  if (!Number.isFinite(amountUsdc) || amountUsdc <= 0 || !Number.isFinite(midRateNgn) || midRateNgn <= 0) return 0;
  return Number((amountUsdc * midRateNgn).toFixed(2));
}
