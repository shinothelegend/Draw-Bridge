import { Keypair } from "@solana/web3.js";
import { createPublicKey, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { EVIDENCE_TTL_MS, openDb, openStore, signMessage } from "../src/index";

describe("store", () => {
  it("drops raw evidence after 24 hours", async () => {
    let clock = new Date("2026-01-01T00:00:00Z");
    const store = await openStore(await openDb(":memory:"), () => clock);
    await store.putEvidence("h", "m", "{}");
    expect((await store.evidence("h"))?.body).toBe("{}");
    clock = new Date(clock.getTime() + EVIDENCE_TTL_MS);
    expect(await store.evidence("h")).toBeNull();
    await store.close();
  });

  it("returns plain objects, which server pages can hand to the browser", async () => {
    const db = await openDb(":memory:");
    const [row] = await db.all<{ n: number }>("SELECT 1 AS n");
    expect(Object.getPrototypeOf(row)).toBe(Object.prototype);
    await db.close();
  });

  it("never caches longer than the evidence window", async () => {
    let clock = new Date("2026-01-01T00:00:00Z");
    const store = await openStore(await openDb(":memory:"), () => clock);
    await store.putCache("k", [1], clock.toISOString(), EVIDENCE_TTL_MS * 10);
    clock = new Date(clock.getTime() + EVIDENCE_TTL_MS);
    expect(await store.cached("k")).toBeNull();
    await store.close();
  });
});

describe("signMessage", () => {
  it("produces a signature the signer's public key verifies", () => {
    const keypair = Keypair.generate();
    const message = new TextEncoder().encode("drawbridge");
    const publicKey = createPublicKey({
      key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(keypair.publicKey.toBytes()).toString("base64url") },
      format: "jwk",
    });
    expect(verify(null, message, publicKey, signMessage(keypair, message))).toBe(true);
  });
});
