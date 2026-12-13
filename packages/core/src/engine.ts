/**
 * Evidence -> snapshot numbers. The attestor runs this to sign; the Verify page runs the same
 * code in the browser on the published evidence, so a displayed number can be re-derived.
 */
import { concentrationHaircutBps, poolDepthE6, tokenDepthE6, type PoolIn } from "./math.js";
import { decimalToScaled } from "./decimal.js";

export interface DepthConfig {
  engineVersion: string;
  impactBps: number;
  ageHaircut: { maxAgeHours: number | null; bps: number }[];
  concentratedDexIds: string[];
  concentratedHaircutBps: number;
  quoteMints: string[];
  concentrationHaircut: { freeTop10Bps: number; maxTop10Bps: number; floorBps: number };
  volatility: { timeframe: string; candles: number; periodsPerDay: number };
  minPoolQuoteUsd: number;
  maxPools: number;
  /** Holder labels that mark a pool vault, which is left out of concentration. */
  poolHolderLabels: string[];
}

export interface EvidencePool {
  address: string;
  dex: string;
  createdAt: string | null;
  /** The other asset of the pair: what a seller receives. The token may be base or quote. */
  counterMint: string;
  reserveUsd: string;
  /** USD value of the counter asset in the pool, from pool composition. Null if not reported. */
  counterLiquidityUsd: string | null;
}

export interface Evidence {
  engineVersion: string;
  configHash: string;
  mint: string;
  symbol: string;
  decimals: number;
  fetchedAt: string;
  priceUsd: string;
  pools: EvidencePool[];
  /** Largest holders in rank order; `isPool` marks pool vaults, which are excluded. */
  holders: { percentage: string; isPool: boolean }[];
  /** Hourly closes, oldest first. */
  closes: string[];
  sources: { url: string; fetchedAt: string }[];
}

export type PoolExclusion = "quote-not-allowed" | "below-minimum";

export interface PoolResult {
  address: string;
  dex: string;
  quoteE6: bigint;
  ageHaircutBps: bigint;
  typeHaircutBps: bigint;
  depthE6: bigint;
  excluded: PoolExclusion | null;
}

export interface SnapshotNumbers {
  priceE12: bigint;
  depthE6: bigint;
  impactBps: number;
  concTop10Bps: number;
  concHaircutBps: number;
  volBps: number;
  poolsCounted: number;
  pools: PoolResult[];
}

const HOUR_MS = 3_600_000;

export function ageHaircutBps(createdAt: string | null, fetchedAt: string, cfg: DepthConfig): number {
  const first = cfg.ageHaircut[0]!;
  if (!createdAt) return first.bps; // unknown age is treated as brand new
  const hours = (Date.parse(fetchedAt) - Date.parse(createdAt)) / HOUR_MS;
  for (const tier of cfg.ageHaircut) {
    if (tier.maxAgeHours === null || hours < tier.maxAgeHours) return tier.bps;
  }
  return first.bps;
}

/** Counter side of a pool: the reported figure, never more than half of total reserves. */
export function counterSideE6(pool: EvidencePool): bigint {
  const half = decimalToScaled(pool.reserveUsd, 6) / 2n;
  if (pool.counterLiquidityUsd === null) return half;
  const reported = decimalToScaled(pool.counterLiquidityUsd, 6);
  return reported < half ? reported : half;
}

export function top10Bps(holders: Evidence["holders"]): number {
  const sum = holders
    .filter((h) => !h.isPool)
    .slice(0, 10)
    .reduce((acc, h) => acc + decimalToScaled(h.percentage, 6), 0n);
  const bps = sum / 10_000n; // percent * 1e6 -> bps
  return Number(bps > 10_000n ? 10_000n : bps);
}

/** Realised volatility of simple hourly returns, scaled to one day, in basis points. */
export function volatilityBps(closes: string[], periodsPerDay: number): number {
  const p = closes.map(Number).filter((x) => Number.isFinite(x) && x > 0);
  if (p.length < 3) return 0;
  const r = p.slice(1).map((x, i) => x / p[i]! - 1);
  const mean = r.reduce((a, b) => a + b, 0) / r.length;
  const variance = r.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (r.length - 1);
  return Math.min(65_535, Math.round(Math.sqrt(variance * periodsPerDay) * 10_000));
}

export function computeSnapshot(ev: Evidence, cfg: DepthConfig): SnapshotNumbers {
  const impact = BigInt(cfg.impactBps);
  const quotes = new Set(cfg.quoteMints);
  const floorE6 = BigInt(cfg.minPoolQuoteUsd) * 1_000_000n;

  const pools: PoolResult[] = ev.pools.map((pool) => {
    const quoteE6 = counterSideE6(pool);
    const age = BigInt(ageHaircutBps(pool.createdAt, ev.fetchedAt, cfg));
    const type = BigInt(cfg.concentratedDexIds.includes(pool.dex) ? cfg.concentratedHaircutBps : 10_000);
    const excluded: PoolExclusion | null = !quotes.has(pool.counterMint)
      ? "quote-not-allowed"
      : quoteE6 < floorE6
        ? "below-minimum"
        : null;
    const depthE6 = excluded ? 0n : (((poolDepthE6(quoteE6, impact) * age) / 10_000n) * type) / 10_000n;
    return { address: pool.address, dex: pool.dex, quoteE6, ageHaircutBps: age, typeHaircutBps: type, depthE6, excluded };
  });

  const counted: PoolIn[] = pools.filter((p) => !p.excluded);
  const conc = top10Bps(ev.holders);
  const c = cfg.concentrationHaircut;
  const concHaircut = concentrationHaircutBps(
    BigInt(conc),
    BigInt(c.freeTop10Bps),
    BigInt(c.maxTop10Bps),
    BigInt(c.floorBps),
  );

  return {
    priceE12: decimalToScaled(ev.priceUsd, 12),
    depthE6: tokenDepthE6(counted, impact, concHaircut),
    impactBps: cfg.impactBps,
    concTop10Bps: conc,
    concHaircutBps: Number(concHaircut),
    volBps: volatilityBps(ev.closes, cfg.volatility.periodsPerDay),
    poolsCounted: Math.min(255, counted.length),
    pools,
  };
}
