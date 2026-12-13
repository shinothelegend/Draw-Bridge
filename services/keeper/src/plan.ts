/** Decisions the keeper takes. Pure; the programs re-check every one of them. */
import { amountForValue, mulDiv } from "@drawbridge/core";
import type { Vault, VaultValuation } from "@drawbridge/sdk";

/** Mirrors the vault program. */
export const COOLDOWN_SLOTS = 25n;
export const MIN_CHUNK_E6 = 1_000_000n;

export interface Sale {
  index: number;
  amount: bigint;
  valueE6: bigint;
}

/** The first position the program would let anyone sell down, and by how much. */
export function deleveragePlan(vault: Vault, val: VaultValuation, slot: bigint): Sale | null {
  if (vault.paused || !val.fresh) return null;
  for (const [index, m] of val.positions.entries()) {
    const position = vault.positions[index]!;
    if (position.amount === 0n || m.stale || m.priceE12 === 0n) continue;
    const last = position.lastDeleverageSlot;
    if (last !== 0n && slot < last + COOLDOWN_SLOTS) continue;

    let allowed =
      m.concTop10Bps > vault.policy.concVetoBps
        ? m.spotE6
        : m.spotE6 > m.capE6
          ? m.spotE6 - m.capE6
          : 0n;
    if (vault.shortfallE6 > 0n) {
      const keep = 10_000n - BigInt(vault.policy.maxSlippageBps);
      const gross = mulDiv(vault.shortfallE6, 10_000n, keep) ?? 0n;
      const raise = gross < m.spotE6 ? gross : m.spotE6;
      if (raise > allowed) allowed = raise;
    }
    // Below a dollar the fees and bounty are not worth a transaction.
    if (allowed < MIN_CHUNK_E6) continue;

    const chunk = m.depthE6 > MIN_CHUNK_E6 ? m.depthE6 : MIN_CHUNK_E6;
    const limit = allowed < chunk ? allowed : chunk;
    let amount = amountForValue(limit, m.priceE12, m.decimals);
    if (amount > position.amount) amount = position.amount;
    if (amount > 0n) return { index, amount, valueE6: limit };
  }
  return null;
}

export interface Sync {
  tokenToUsdc: boolean;
  amountIn: bigint;
}

/**
 * The swap that moves a constant-product pool to the attested price, or null when it is
 * already within `toleranceBps`. Reserves are in base units.
 */
export function priceSync(
  tokenReserve: bigint,
  usdcReserve: bigint,
  priceE12: bigint,
  decimals: number,
  toleranceBps = 50,
): Sync | null {
  if (tokenReserve === 0n || usdcReserve === 0n || priceE12 === 0n) return null;
  const x = Number(tokenReserve);
  const y = Number(usdcReserve);
  // Base units of USDC per base unit of token.
  const target = (Number(priceE12) / 1e12) * 10 ** (6 - decimals);
  const current = y / x;
  if (Math.abs(current / target - 1) * 10_000 <= toleranceBps) return null;
  const k = x * y;
  const amountIn =
    current < target ? Math.sqrt(k * target) - y : Math.sqrt(k / target) - x;
  return amountIn >= 1 ? { tokenToUsdc: current > target, amountIn: BigInt(Math.floor(amountIn)) } : null;
}
