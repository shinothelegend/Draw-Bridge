/**
 * TypeScript mirror of `crates/drawbridge-math`. Every function must match Rust bit-for-bit;
 * `tests/golden/vectors.json` is generated from here and verified by the Rust test suite.
 */
export const BPS = 10_000n;
export const PRICE_SCALE = 1_000_000_000_000n;
export const USD_SCALE = 1_000_000n;
export const U64_MAX = (1n << 64n) - 1n;
const U128_MAX = (1n << 128n) - 1n;

const sat = (v: bigint): bigint => (v > U64_MAX ? U64_MAX : v);
const min = (a: bigint, b: bigint): bigint => (a < b ? a : b);

export function mulDiv(a: bigint, b: bigint, d: bigint): bigint | null {
  if (d === 0n) return null;
  const q = (a * b) / d;
  return q > U64_MAX ? null : q;
}

export function poolDepthE6(quoteE6: bigint, impactBps: bigint): bigint {
  if (impactBps >= BPS) return 0n;
  return sat((quoteE6 * impactBps) / (BPS - impactBps));
}

export interface PoolIn {
  quoteE6: bigint;
  ageHaircutBps: bigint;
  typeHaircutBps: bigint;
}

export function concentrationHaircutBps(top10: bigint, free: bigint, max: bigint, floor: bigint): bigint {
  if (top10 <= free || max <= free) return BPS;
  if (top10 >= max) return floor;
  return BPS - ((BPS - floor) * (top10 - free)) / (max - free);
}

export function tokenDepthE6(pools: PoolIn[], impactBps: bigint, concHaircutBps: bigint): bigint {
  let sum = 0n;
  for (const p of pools) {
    let d = poolDepthE6(p.quoteE6, impactBps);
    d = (d * p.ageHaircutBps) / BPS;
    d = (d * p.typeHaircutBps) / BPS;
    sum += d;
  }
  return sat((sum * concHaircutBps) / BPS);
}

export function tokenCap(navE6: bigint, depthE6: bigint, maxNavBps: bigint, depthKBps: bigint): bigint {
  return sat(min((navE6 * maxNavBps) / BPS, (depthE6 * depthKBps) / BPS));
}

export function valueE6(amount: bigint, priceE12: bigint, decimals: number): bigint {
  const raw = amount * priceE12;
  if (raw > U128_MAX) return U64_MAX;
  return sat(raw / 10n ** BigInt(decimals) / (PRICE_SCALE / USD_SCALE));
}

export function amountForValue(usdE6: bigint, priceE12: bigint, decimals: number): bigint {
  if (priceE12 === 0n) return 0n;
  const raw = usdE6 * (PRICE_SCALE / USD_SCALE) * 10n ** BigInt(decimals);
  if (raw > U128_MAX) return U64_MAX;
  return sat(raw / priceE12);
}

function virtualQuote(depthE6: bigint, iBps: bigint): bigint {
  if (iBps === 0n || iBps >= BPS) return 0n;
  return (depthE6 * (BPS - iBps)) / iBps;
}

export function impactBps(sellE6: bigint, depthE6: bigint, iBps: bigint): bigint {
  const h = virtualQuote(depthE6, iBps);
  if (h === 0n) return BPS;
  return min((sellE6 * BPS) / (h + sellE6), BPS);
}

export function exitValue(spotE6: bigint, depthE6: bigint, iBps: bigint): bigint {
  const h = virtualQuote(depthE6, iBps);
  if (h === 0n || spotE6 === 0n) return 0n;
  const p = spotE6 * h;
  if (p > U128_MAX) return sat(min(h, spotE6));
  return sat(p / (h + spotE6));
}

export function effectiveDepth(
  base: bigint,
  target: bigint,
  rampStartSlot: bigint,
  lastSlot: bigint,
  now: bigint,
  rampSlots: bigint,
  maxAgeSlots: bigint,
): bigint {
  const age = now > lastSlot ? now - lastSlot : 0n;
  if (age > maxAgeSlots) return 0n;
  if (target <= base || rampSlots === 0n) return target;
  const elapsed = min(now > rampStartSlot ? now - rampStartSlot : 0n, rampSlots);
  return base + ((target - base) * elapsed) / rampSlots;
}

export type Status = "Open" | "Capped" | "Raised" | "Sealed";

export function deriveStatus(s: {
  paused: boolean;
  stale: boolean;
  depthE6: bigint;
  concTop10Bps: bigint;
  concVetoBps: bigint;
  positionE6: bigint;
  capE6: bigint;
}): Status {
  if (s.paused || s.stale || s.depthE6 === 0n) return "Sealed";
  if (s.concTop10Bps > s.concVetoBps || s.positionE6 > s.capE6) return "Raised";
  if (s.positionE6 * 10n >= s.capE6 * 9n) return "Capped";
  return "Open";
}

/** The first deposit sets one share to one unit of USDC. */
export function sharesForDeposit(amountE6: bigint, supply: bigint, navE6: bigint): bigint | null {
  return supply === 0n ? amountE6 : mulDiv(amountE6, supply, navE6);
}

export interface Fill {
  shares: bigint;
  usdcE6: bigint;
  shortfallE6: bigint;
}

export function fillEpoch(requested: bigint, supply: bigint, exitNavE6: bigint, availableE6: bigint): Fill | null {
  if (requested > supply || supply === 0n) return null;
  const owed = mulDiv(requested, exitNavE6, supply);
  if (owed === null) return null;
  if (owed === 0n) return { shares: 0n, usdcE6: 0n, shortfallE6: 0n };
  if (owed <= availableE6) return { shares: requested, usdcE6: owed, shortfallE6: 0n };
  const shares = mulDiv(availableE6, supply, exitNavE6);
  if (shares === null) return null;
  const usdcE6 = mulDiv(shares, exitNavE6, supply);
  if (usdcE6 === null) return null;
  return { shares, usdcE6, shortfallE6: owed - usdcE6 };
}
