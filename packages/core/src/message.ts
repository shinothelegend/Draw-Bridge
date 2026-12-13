/** Byte-for-byte mirror of `drawbridge_math::message`. */
export const DOMAIN = "DRAWBRIDGE/SNAP/v1";
export const MESSAGE_LEN = 18 + 32 * 3 + 8 * 3 + 2 * 3 + 1 + 8 + 32;

export interface SnapshotMessage {
  oracleProgram: Uint8Array;
  oracleConfig: Uint8Array;
  mint: Uint8Array;
  epoch: bigint;
  priceE12: bigint;
  depthE6: bigint;
  impactBps: number;
  concTop10Bps: number;
  volBps: number;
  poolsCounted: number;
  observedSlot: bigint;
  evidenceHash: Uint8Array;
}

export function encodeMessage(m: SnapshotMessage): Uint8Array {
  const out = new Uint8Array(MESSAGE_LEN);
  const view = new DataView(out.buffer);
  let at = 0;
  const bytes = (b: Uint8Array, len: number) => {
    if (b.length !== len) throw new Error(`expected ${len} bytes, got ${b.length}`);
    out.set(b, at);
    at += len;
  };
  const u64 = (v: bigint) => {
    if (v < 0n || v >= 1n << 64n) throw new Error("u64 out of range");
    view.setBigUint64(at, v, true);
    at += 8;
  };
  const u16 = (v: number) => {
    if (!Number.isInteger(v) || v < 0 || v > 65_535) throw new Error("u16 out of range");
    view.setUint16(at, v, true);
    at += 2;
  };
  bytes(new TextEncoder().encode(DOMAIN), 18);
  bytes(m.oracleProgram, 32);
  bytes(m.oracleConfig, 32);
  bytes(m.mint, 32);
  u64(m.epoch);
  u64(m.priceE12);
  u64(m.depthE6);
  u16(m.impactBps);
  u16(m.concTop10Bps);
  u16(m.volBps);
  if (m.poolsCounted < 0 || m.poolsCounted > 255) throw new Error("u8 out of range");
  out[at++] = m.poolsCounted;
  u64(m.observedSlot);
  bytes(m.evidenceHash, 32);
  return out;
}
