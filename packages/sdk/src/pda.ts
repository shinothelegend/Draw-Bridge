import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { PROGRAM_ID } from "./ids.js";

type Seed = string | PublicKey | Uint8Array;

// Keys are recognised by shape: a second copy of web3.js must not change the derived address.
const bytes = (seed: Seed): Uint8Array =>
  typeof seed === "string"
    ? new TextEncoder().encode(seed)
    : seed instanceof Uint8Array
      ? seed
      : seed.toBytes();

const find = (program: PublicKey, ...seeds: Seed[]): PublicKey =>
  PublicKey.findProgramAddressSync(seeds.map(bytes), program)[0];

export const u64le = (value: bigint): Uint8Array => {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, value, true);
  return out;
};

export const pda = {
  registry: (admin: PublicKey) => find(PROGRAM_ID.registry, "registry", admin),
  treasury: (registry: PublicKey) => find(PROGRAM_ID.registry, "treasury", registry),
  config: (admin: PublicKey) => find(PROGRAM_ID.oracle, "config", admin),
  snapshot: (config: PublicKey, mint: PublicKey) =>
    find(PROGRAM_ID.oracle, "snap", config, mint),
  vault: (authority: PublicKey, seed: bigint) =>
    find(PROGRAM_ID.vault, "vault", authority, u64le(seed)),
  shares: (vault: PublicKey) => find(PROGRAM_ID.vault, "shares", vault),
  queue: (vault: PublicKey) => find(PROGRAM_ID.queue, "queue", vault),
  epoch: (queue: PublicKey, id: bigint) =>
    find(PROGRAM_ID.queue, "epoch", queue, u64le(id)),
  ticket: (queue: PublicKey, owner: PublicKey) =>
    find(PROGRAM_ID.queue, "ticket", queue, owner),
  pool: (mint: PublicKey, usdc: PublicKey) => find(PROGRAM_ID.cpmm, "pool", mint, usdc),
};

export const ata = (owner: PublicKey, mint: PublicKey): PublicKey =>
  getAssociatedTokenAddressSync(mint, owner, true);
