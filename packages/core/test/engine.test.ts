import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decimalToScaled, scaledToDecimal } from "../src/decimal.js";
import { computeSnapshot, volatilityBps, type DepthConfig, type Evidence } from "../src/engine.js";
import { canonicalJson } from "../src/hash.js";
import { exitValue, poolDepthE6 } from "../src/math.js";

const cfg = JSON.parse(
  readFileSync(new URL("../../../config/depth.json", import.meta.url), "utf8"),
) as DepthConfig;
const USDC = cfg.quoteMints[0]!;

/** Hand-built rule inputs, chosen so each expected value can be checked by hand. */
const evidence = (over: Partial<Evidence> = {}): Evidence => ({
  engineVersion: cfg.engineVersion,
  configHash: "",
  mint: "M",
  symbol: "T",
  decimals: 6,
  fetchedAt: "2026-12-13T00:00:00.000Z",
  priceUsd: "0.00002345",
  pools: [
    { address: "a", dex: "raydium", createdAt: "2026-01-01T00:00:00Z", counterMint: USDC, reserveUsd: "196000", counterLiquidityUsd: null },
  ],
  holders: [],
  closes: [],
  sources: [],
  ...over,
});

describe("decimal parsing", () => {
  it("keeps precision that floats lose", () => {
    expect(decimalToScaled("0.000023456789012345", 12)).toBe(23456789n);
    expect(decimalToScaled("2.5e-7", 12)).toBe(250000n);
    expect(decimalToScaled("123", 6)).toBe(123000000n);
    expect(scaledToDecimal(1234567n, 6)).toBe("1.234567");
  });
  it("rejects negatives and junk", () => {
    expect(() => decimalToScaled("-1", 6)).toThrow();
    expect(() => decimalToScaled("NaN", 6)).toThrow();
  });
});

describe("engine", () => {
  it("applies the closed form to the quote side", () => {
    const s = computeSnapshot(evidence(), cfg);
    expect(s.depthE6).toBe(2_000_000_000n); // $98,000 * 0.02 / 0.98
    expect(s.priceE12).toBe(23_450_000n);
    expect(s.poolsCounted).toBe(1);
  });
  it("uses reported quote liquidity only when it is lower than half the reserves", () => {
    const pool = evidence().pools[0]!;
    const low = computeSnapshot(evidence({ pools: [{ ...pool, counterLiquidityUsd: "49000" }] }), cfg);
    const high = computeSnapshot(evidence({ pools: [{ ...pool, counterLiquidityUsd: "150000" }] }), cfg);
    expect(low.depthE6).toBe(1_000_000_000n);
    expect(high.depthE6).toBe(2_000_000_000n);
  });
  it("haircuts young and concentrated-liquidity pools and skips long-tail quotes", () => {
    const pool = evidence().pools[0]!;
    const young = computeSnapshot(evidence({ pools: [{ ...pool, createdAt: "2026-12-12T12:00:00Z" }] }), cfg);
    const clmm = computeSnapshot(evidence({ pools: [{ ...pool, dex: "orca" }] }), cfg);
    const other = computeSnapshot(evidence({ pools: [{ ...pool, counterMint: "Other" }] }), cfg);
    expect(young.depthE6).toBe(600_000_000n);
    expect(clmm.depthE6).toBe(1_000_000_000n);
    expect(other.depthE6).toBe(0n);
    expect(other.pools[0]!.excluded).toBe("quote-not-allowed");
  });
  it("excludes pool vaults from holder concentration", () => {
    const s = computeSnapshot(
      evidence({ holders: [{ percentage: "60", isPool: true }, { percentage: "50", isPool: false }] }),
      cfg,
    );
    expect(s.concTop10Bps).toBe(5000);
    expect(s.depthE6).toBe(1_500_000_000n);
  });
  it("computes volatility from simple returns", () => {
    expect(volatilityBps(["1", "1", "1", "1"], 24)).toBe(0);
    expect(volatilityBps(["100", "110", "99", "108.9"], 24)).toBeGreaterThan(4000);
  });
});

describe("math identities", () => {
  it("selling the depth costs the quoted impact", () => {
    const depth = poolDepthE6(98_000_000_000n, 200n);
    expect(exitValue(depth, depth, 200n)).toBe((depth * 98n) / 100n);
  });
  it("canonical JSON ignores key order", () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: "x" }] })).toBe('{"a":[{"c":"x","d":2}],"b":1}');
  });
});
