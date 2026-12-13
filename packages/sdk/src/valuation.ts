import {
  deriveStatus,
  effectiveDepth,
  exitValue,
  tokenCap,
  valueE6,
} from "@drawbridge/core";
import type { PublicKey } from "@solana/web3.js";
import type { DepthSnapshot, TokenStatus, Vault } from "./accounts.js";

export interface PositionMark {
  mint: PublicKey;
  amount: bigint;
  decimals: number;
  priceE12: bigint;
  spotE6: bigint;
  exitE6: bigint;
  depthE6: bigint;
  capE6: bigint;
  concTop10Bps: number;
  impactBps: number;
  stale: boolean;
  ageSlots: bigint;
  status: TokenStatus;
}

export interface VaultValuation {
  bufferE6: bigint;
  spotNavE6: bigint;
  exitNavE6: bigint;
  positions: PositionMark[];
  /** False when a held token has a stale price, so NAV must not be relied on. */
  fresh: boolean;
}

/** Client-side mirror of the vault program's `Valuation::load`, for display. */
export function valuate(vault: Vault, snapshots: DepthSnapshot[], slot: bigint): VaultValuation {
  if (snapshots.length !== vault.positions.length) {
    throw new Error("one snapshot per position, in position order");
  }
  const marks = vault.positions.map((position, i) => {
    const s = snapshots[i] as DepthSnapshot;
    if (!s.mint.equals(position.mint)) throw new Error("snapshot mint does not match position");
    const ageSlots = slot > s.lastSlot ? slot - s.lastSlot : 0n;
    const depthE6 = effectiveDepth(
      s.baseDepthE6,
      s.targetDepthE6,
      s.rampStartSlot,
      s.lastSlot,
      slot,
      s.rampSlots,
      vault.policy.maxAgeSlots,
    );
    const spotE6 = valueE6(position.amount, s.priceE12, position.decimals);
    return {
      mint: position.mint,
      amount: position.amount,
      decimals: position.decimals,
      priceE12: s.priceE12,
      spotE6,
      exitE6: exitValue(spotE6, depthE6, BigInt(s.impactBps)),
      depthE6,
      concTop10Bps: s.concTop10Bps,
      impactBps: s.impactBps,
      stale: ageSlots > vault.policy.maxAgeSlots,
      ageSlots,
    };
  });
  const spotNavE6 = marks.reduce((sum, m) => sum + m.spotE6, vault.bufferE6);
  const exitNavE6 = marks.reduce((sum, m) => sum + m.exitE6, vault.bufferE6);
  const positions = marks.map((m): PositionMark => {
    const capE6 = tokenCap(
      spotNavE6,
      m.depthE6,
      BigInt(vault.policy.maxNavBpsPerToken),
      BigInt(vault.policy.depthKBps),
    );
    const status = deriveStatus({
      paused: vault.paused,
      stale: m.stale,
      depthE6: m.depthE6,
      concTop10Bps: BigInt(m.concTop10Bps),
      concVetoBps: BigInt(vault.policy.concVetoBps),
      positionE6: m.spotE6,
      capE6,
    });
    return { ...m, capE6, status };
  });
  return {
    bufferE6: vault.bufferE6,
    spotNavE6,
    exitNavE6,
    positions,
    fresh: positions.every((p) => p.amount === 0n || !p.stale),
  };
}
