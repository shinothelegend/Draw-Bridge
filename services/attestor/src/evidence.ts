/** Raw CoinGecko responses -> the minimal evidence bundle the depth engine reads. Pure. */
import { addressOf, type Pool } from "@drawbridge/coingecko";
import type { DepthConfig, Evidence, EvidencePool } from "@drawbridge/core";

export interface RawHolder {
  address: string;
  label?: string | null;
  percentage: string;
}

export interface EvidenceInput {
  mint: string;
  symbol: string;
  decimals: number;
  priceUsd: string;
  pools: Pool[];
  holders: RawHolder[];
  /** `[timestamp, open, high, low, close, volume]`, in any order. */
  candles: number[][];
  fetchedAt: string;
  sources: Evidence["sources"];
  cfg: DepthConfig;
  configHash: string;
}

const isAmount = (v: string | null): v is string => v !== null && /^\d/.test(v);

export function evidencePool(pool: Pool, mint: string): EvidencePool | null {
  const a = pool.attributes;
  const base = addressOf(pool.relationships.base_token?.data.id);
  const quote = addressOf(pool.relationships.quote_token?.data.id);
  if ((base !== mint && quote !== mint) || !isAmount(a.reserve_in_usd)) return null;
  const tokenIsBase = base === mint;
  const counter = tokenIsBase ? a.quote_token_liquidity_usd : a.base_token_liquidity_usd;
  return {
    address: a.address,
    dex: pool.relationships.dex?.data.id ?? "unknown",
    createdAt: a.pool_created_at ?? null,
    counterMint: tokenIsBase ? quote : base,
    reserveUsd: a.reserve_in_usd,
    counterLiquidityUsd: isAmount(counter) ? counter : null,
  };
}

export function buildEvidence(input: EvidenceInput): Evidence {
  const { cfg, mint } = input;
  const pools = input.pools
    .map((p) => evidencePool(p, mint))
    .filter((p): p is EvidencePool => p !== null)
    .sort((a, b) => Number(b.reserveUsd) - Number(a.reserveUsd) || a.address.localeCompare(b.address))
    .slice(0, cfg.maxPools);

  const poolAddresses = new Set(input.pools.map((p) => p.attributes.address));
  const labels = cfg.poolHolderLabels.map((l) => l.toLowerCase());
  const holders = input.holders.map((h) => ({
    percentage: h.percentage,
    isPool:
      poolAddresses.has(h.address) || labels.some((l) => (h.label ?? "").toLowerCase().includes(l)),
  }));

  const closes = [...input.candles]
    .sort((a, b) => a[0]! - b[0]!)
    .slice(-cfg.volatility.candles)
    .map((c) => String(c[4]));

  return {
    engineVersion: cfg.engineVersion,
    configHash: input.configHash,
    mint,
    symbol: input.symbol,
    decimals: input.decimals,
    fetchedAt: input.fetchedAt,
    priceUsd: input.priceUsd,
    pools,
    holders,
    closes,
    sources: input.sources,
  };
}
