import { Keypair } from "@solana/web3.js";
import type { DepthSnapshot, Vault } from "@drawbridge/sdk";
import { valuate } from "@drawbridge/sdk";
import { describe, expect, it } from "vitest";
import { deleveragePlan, priceSync } from "../src/plan.js";

// Arbitrary round numbers chosen to exercise the arithmetic; they describe no real market.
const mint = Keypair.generate().publicKey;
const USD = 1_000_000n;

const vault = (amount: bigint, extra: Partial<Vault> = {}): Vault => ({
  authority: mint,
  guardian: mint,
  oracleConfig: mint,
  usdcMint: mint,
  sharesMint: mint,
  seed: 0n,
  policy: {
    maxNavBpsPerToken: 2_000,
    depthKBps: 10_000,
    maxLongtailBps: 6_000,
    minBufferBps: 1_000,
    concVetoBps: 6_000,
    maxSlippageBps: 300,
    deleverageBountyBps: 50,
    maxAgeSlots: 100n,
    timelockSlots: 0n,
    maxTvlE6: 1_000_000n * USD,
  },
  pendingPolicy: null,
  pendingPolicyEta: 0n,
  pendingToken: null,
  bufferE6: 500n * USD,
  shortfallE6: 0n,
  paused: false,
  positions: [{ mint, snapshot: mint, decimals: 6, amount, status: "Open", lastDeleverageSlot: 0n }],
  ...extra,
});

const snapshot = (depthE6: bigint): DepthSnapshot => ({
  config: mint,
  mint,
  epoch: 1n,
  priceE12: 1_000_000_000_000n,
  baseDepthE6: depthE6,
  targetDepthE6: depthE6,
  rampStartSlot: 0n,
  rampSlots: 0n,
  impactBps: 200,
  concTop10Bps: 0,
  volBps: 0,
  poolsCounted: 1,
  evidenceHash: [],
  lastSlot: 1_000n,
  signersBitmap: 3,
});

const plan = (v: Vault, depthE6: bigint, slot = 1_000n) =>
  deleveragePlan(v, valuate(v, [snapshot(depthE6)], slot), slot);

describe("deleveragePlan", () => {
  it("does nothing within the cap", () => {
    expect(plan(vault(50n * USD), 1_000n * USD)).toBeNull();
  });

  it("sells no more than the excess over the cap", () => {
    // NAV 1000, position 500, cap 20% = 200.
    expect(plan(vault(500n * USD), 1_000n * USD)?.valueE6).toBe(300n * USD);
  });

  it("limits one sale to the measured depth", () => {
    expect(plan(vault(500n * USD), 100n * USD)?.valueE6).toBe(100n * USD);
  });

  it("never forces a sale on stale data", () => {
    expect(plan(vault(500n * USD), 1_000n * USD, 1_101n)).toBeNull();
  });
});

describe("priceSync", () => {
  it("leaves a pool already at the price alone", () => {
    expect(priceSync(1_000_000n, 2_000_000n, 2_000_000_000_000n, 6)).toBeNull();
  });

  it("buys the token when the pool is cheap and sells it when dear", () => {
    expect(priceSync(1_000_000n, 1_000_000n, 4_000_000_000_000n, 6)).toEqual({
      tokenToUsdc: false,
      amountIn: 1_000_000n,
    });
    expect(priceSync(1_000_000n, 4_000_000n, 1_000_000_000_000n, 6)).toEqual({
      tokenToUsdc: true,
      amountIn: 1_000_000n,
    });
  });
});
