/** Picks the watchlist from live pool data: the busiest tokens inside the long-tail band. */
import { addressOf, type Endpoints } from "@drawbridge/coingecko";
import type { Store } from "@drawbridge/runtime";

export interface DiscoveryConfig {
  size: number;
  refreshHours: number;
  reserveMinUsd: number;
  reserveMaxUsd: number;
  volumeMinUsd: number;
  ageMinHours: number;
  maxPages: number;
  fdvMaxUsd: number;
  /** Tokens left out by hand; the Methodology page says which. */
  excludeMints: string[];
}

export async function discover(
  api: Endpoints,
  store: Store,
  cfg: DiscoveryConfig,
  quoteMints: string[],
): Promise<string[]> {
  const hit = await store.cached<string[]>("watchlist");
  if (hit) return hit.value;

  const quotes = new Set(quoteMints);
  const found: string[] = [];
  let fetchedAt = new Date().toISOString();
  for (let page = 1; page <= cfg.maxPages && found.length < cfg.size; page++) {
    const res = await api.megafilter({ ...cfg, page });
    fetchedAt = res.fetchedAt;
    for (const pool of res.data.data) {
      const base = addressOf(pool.relationships.base_token?.data.id);
      const quote = addressOf(pool.relationships.quote_token?.data.id);
      // Keep pairs with exactly one quote asset; the other side is the candidate.
      if (quotes.has(base) === quotes.has(quote)) continue;
      const mint = quotes.has(quote) ? base : quote;
      if (!cfg.excludeMints.includes(mint) && !found.includes(mint) && found.length < cfg.size) found.push(mint);
    }
    if (!res.data.data.length) break;
  }
  if (found.length) await store.putCache("watchlist", found, fetchedAt, cfg.refreshHours * 3_600_000);
  return found;
}
