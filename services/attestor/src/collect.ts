/** Reads one token from CoinGecko. Slow-moving series are reused for a while to save credits. */
import type { Endpoints, Fetched } from "@drawbridge/coingecko";
import type { DepthConfig, Evidence } from "@drawbridge/core";
import type { Store } from "@drawbridge/runtime";
import { buildEvidence, type RawHolder } from "./evidence.js";

const HOLDERS_TTL_MS = 30 * 60_000;
const CANDLES_TTL_MS = 30 * 60_000;
const HOLDERS_CHART_TTL_MS = 6 * 3_600_000;

async function reuse<T>(
  store: Store,
  key: string,
  ttlMs: number,
  load: () => Promise<{ value: T; url: string; fetchedAt: string }>,
): Promise<{ value: T; source: { url: string; fetchedAt: string } }> {
  const hit = await store.cached<{ value: T; url: string }>(key);
  if (hit) return { value: hit.value.value, source: { url: hit.value.url, fetchedAt: hit.fetchedAt } };
  const fresh = await load();
  await store.putCache(key, { value: fresh.value, url: fresh.url }, fresh.fetchedAt, ttlMs);
  return { value: fresh.value, source: { url: fresh.url, fetchedAt: fresh.fetchedAt } };
}

const source = (f: Fetched<unknown>) => ({ url: f.url, fetchedAt: f.fetchedAt });

export async function collect(
  api: Endpoints,
  store: Store,
  mint: string,
  cfg: DepthConfig,
  configHash: string,
): Promise<Evidence> {
  const token = await api.token(mint);
  const info = token.data.data.attributes;
  if (!info.price_usd) throw new Error("no price reported");

  const listed = await api.tokenPools(mint);
  const addresses = listed.data.data.map((p) => p.attributes.address).slice(0, cfg.maxPools);
  if (!addresses.length) throw new Error("no pools reported");
  const composed = await api.poolsWithComposition(addresses);

  const holders = await reuse<RawHolder[]>(store, `holders:${mint}`, HOLDERS_TTL_MS, async () => {
    const res = await api.topHolders(mint);
    return { value: res.data.data.attributes.holders, url: res.url, fetchedAt: res.fetchedAt };
  });
  const candles = await reuse<number[][]>(store, `candles:${mint}`, CANDLES_TTL_MS, async () => {
    const res = await api.hourlyOhlcv(mint, cfg.volatility.candles);
    return { value: res.data.data.attributes.ohlcv_list, url: res.url, fetchedAt: res.fetchedAt };
  });

  await store.putToken({
    mint,
    symbol: info.symbol,
    name: info.name,
    imageUrl: info.image_url ?? null,
    decimals: info.decimals,
  });

  return buildEvidence({
    mint,
    symbol: info.symbol,
    decimals: info.decimals,
    priceUsd: info.price_usd,
    pools: composed.data.data,
    holders: holders.value,
    candles: candles.value,
    fetchedAt: composed.fetchedAt,
    sources: [source(token), source(listed), source(composed), holders.source, candles.source],
    cfg,
    configHash,
  });
}

/** Holder count over time, shown on the token page. Not an input to any signed number. */
export async function refreshHoldersChart(api: Endpoints, store: Store, mint: string): Promise<void> {
  await reuse(store, `holders-chart:${mint}`, HOLDERS_CHART_TTL_MS, async () => {
    const res = await api.holdersChart(mint, "30");
    return { value: res.data.data.attributes.token_holders_list, url: res.url, fetchedAt: res.fetchedAt };
  });
}
