/**
 * Writes tests/golden/vectors.json from the TypeScript engine. The inputs are arbitrary
 * integers from a fixed-seed generator (they exercise the arithmetic, they are not market
 * data). The Rust test in crates/drawbridge-math must reproduce every output bit-for-bit.
 */
import { writeFileSync } from "node:fs";
import * as m from "../src/math";
import { encodeMessage } from "../src/message";
import { toHex } from "../src/hash";

let state = 0x9e3779b97f4a7c15n;
const next = (): bigint => {
  state = (state * 6364136223846793005n + 1442695040888963407n) & m.U64_MAX;
  return state;
};
/** Value with a random bit length, so both tiny and huge magnitudes appear. */
const rand = (maxBits = 60): bigint => next() >> BigInt(64 - Number(1n + (next() % BigInt(maxBits))));
const upTo = (n: bigint): bigint => next() % (n + 1n);

const N = 250;
const s = (v: bigint | null) => (v === null ? null : v.toString());
const cases = <T>(f: () => T): T[] => Array.from({ length: N }, f);

const vectors = {
  poolDepth: cases(() => {
    const [quote, i] = [rand(), upTo(10_000n)];
    return { quote: s(quote), i: s(i), out: s(m.poolDepthE6(quote, i)) };
  }),
  tokenDepth: cases(() => {
    const i = 1n + upTo(2_000n);
    const conc = 5_000n + upTo(5_000n);
    const pools = Array.from({ length: Number(upTo(6n)) }, () => ({
      quoteE6: rand(50),
      ageHaircutBps: upTo(10_000n),
      typeHaircutBps: upTo(10_000n),
    }));
    return {
      pools: pools.map((p) => [s(p.quoteE6), s(p.ageHaircutBps), s(p.typeHaircutBps)]),
      i: s(i),
      conc: s(conc),
      out: s(m.tokenDepthE6(pools, i, conc)),
    };
  }),
  concentration: cases(() => {
    const top = upTo(10_000n);
    return { top: s(top), out: s(m.concentrationHaircutBps(top, 2000n, 8000n, 5000n)) };
  }),
  tokenCap: cases(() => {
    const [nav, depth, max, k] = [rand(), rand(), upTo(10_000n), upTo(100_000n)];
    return { nav: s(nav), depth: s(depth), max: s(max), k: s(k), out: s(m.tokenCap(nav, depth, max, k)) };
  }),
  value: cases(() => {
    const [amount, price, decimals] = [rand(), rand(), Number(upTo(9n))];
    return {
      amount: s(amount),
      price: s(price),
      decimals,
      out: s(m.valueE6(amount, price, decimals)),
      back: s(m.amountForValue(rand(40), price, decimals)),
      usd: "",
    };
  }),
  exit: cases(() => {
    const [spot, depth, i] = [rand(), rand(), 1n + upTo(9_998n)];
    return {
      spot: s(spot),
      depth: s(depth),
      i: s(i),
      out: s(m.exitValue(spot, depth, i)),
      impact: s(m.impactBps(spot, depth, i)),
    };
  }),
  ramp: cases(() => {
    const [base, target] = [rand(50), rand(50)];
    const [start, ramp] = [upTo(1_000n), upTo(500n)];
    const last = start;
    const now = last + upTo(2_000n);
    const age = upTo(1_500n);
    return {
      args: [base, target, start, last, now, ramp, age].map(s),
      out: s(m.effectiveDepth(base, target, start, last, now, ramp, age)),
    };
  }),
  fill: cases(() => {
    const supply = 1n + rand(48);
    const requested = upTo(supply);
    const [nav, available] = [rand(48), rand(48)];
    const f = m.fillEpoch(requested, supply, nav, available)!;
    return {
      args: [requested, supply, nav, available].map(s),
      out: [f.shares, f.usdcE6, f.shortfallE6].map(s),
    };
  }),
  shares: cases(() => {
    const amount = rand(48);
    const supply = upTo(7n) === 0n ? 0n : rand(48);
    const nav = upTo(15n) === 0n ? 0n : rand(48);
    return { args: [amount, supply, nav].map(s), out: s(m.sharesForDeposit(amount, supply, nav)) };
  }),
  message: cases(() => {
    const bytes = () => Uint8Array.from({ length: 32 }, () => Number(upTo(255n)));
    const msg = {
      oracleProgram: bytes(),
      oracleConfig: bytes(),
      mint: bytes(),
      epoch: rand(64),
      priceE12: rand(64),
      depthE6: rand(64),
      impactBps: Number(upTo(10_000n)),
      concTop10Bps: Number(upTo(10_000n)),
      volBps: Number(upTo(65_535n)),
      poolsCounted: Number(upTo(255n)),
      observedSlot: rand(64),
      evidenceHash: bytes(),
    };
    return {
      program: toHex(msg.oracleProgram),
      config: toHex(msg.oracleConfig),
      mint: toHex(msg.mint),
      hash: toHex(msg.evidenceHash),
      nums: [msg.epoch, msg.priceE12, msg.depthE6, msg.observedSlot].map(s),
      small: [msg.impactBps, msg.concTop10Bps, msg.volBps, msg.poolsCounted],
      out: toHex(encodeMessage(msg)),
    };
  }),
};

// amountForValue takes its own input; record it so Rust can replay it.
for (const v of vectors.value) {
  const usd = rand(40);
  v.usd = usd.toString();
  v.back = m.amountForValue(usd, BigInt(v.price!), v.decimals).toString();
}

const out = new URL("../../../tests/golden/vectors.json", import.meta.url);
writeFileSync(out, JSON.stringify(vectors) + "\n");
console.log(`wrote ${Object.values(vectors).reduce((a, v) => a + v.length, 0)} vectors`);
