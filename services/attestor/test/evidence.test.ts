import { describe, expect, it } from "vitest";
import { evidencePool } from "../src/evidence.js";

// Placeholder addresses and round figures: this checks which side of a pair is read.
const pool = (base: string, quote: string) => ({
  id: "solana_P",
  attributes: {
    address: "P",
    name: "A / B",
    pool_created_at: null,
    reserve_in_usd: "100",
    base_token_price_usd: null,
    quote_token_price_usd: null,
    base_token_liquidity_usd: "70",
    quote_token_liquidity_usd: "30",
    volume_usd: null,
  },
  relationships: {
    base_token: { data: { id: `solana_${base}` } },
    quote_token: { data: { id: `solana_${quote}` } },
    dex: { data: { id: "d" } },
  },
});

describe("evidencePool", () => {
  it("reads the other side whether the token is base or quote", () => {
    expect(evidencePool(pool("T", "Q"), "T")).toMatchObject({ counterMint: "Q", counterLiquidityUsd: "30" });
    expect(evidencePool(pool("Q", "T"), "T")).toMatchObject({ counterMint: "Q", counterLiquidityUsd: "70" });
  });

  it("drops a pool that does not hold the token", () => {
    expect(evidencePool(pool("X", "Q"), "T")).toBeNull();
  });
});
