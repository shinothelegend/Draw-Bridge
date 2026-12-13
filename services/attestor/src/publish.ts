/** Signs one snapshot with a quorum of attestors and submits it to the oracle program. */
import type { SnapshotNumbers } from "@drawbridge/core";
import { send, signMessage } from "@drawbridge/runtime";
import {
  builders,
  fetchAccount,
  pda,
  snapshotMessage,
  type Builders,
  type DepthSnapshot,
  type SnapshotValues,
} from "@drawbridge/sdk";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";

export interface Publisher {
  connection: Connection;
  submitter: Keypair;
  attestors: Keypair[];
  threshold: number;
  config: PublicKey;
  registry: PublicKey;
  sdk: Builders;
  /** Advances every submission so all attestors take turns. */
  turn: number;
}

export function publisher(p: Omit<Publisher, "sdk" | "turn">): Publisher {
  if (p.attestors.length < p.threshold) throw new Error("not enough attestor keys for a quorum");
  return { ...p, sdk: builders(p.connection), turn: 0 };
}

export async function publish(
  p: Publisher,
  mint: PublicKey,
  numbers: SnapshotNumbers,
  evidenceHash: Uint8Array,
  observedSlot: bigint,
): Promise<{ epoch: bigint; signature: string }> {
  const address = pda.snapshot(p.config, mint);
  const previous = await fetchAccount<DepthSnapshot>(p.connection, "oracle", "DepthSnapshot", address);
  // Unix seconds keep epochs increasing across restarts without local state.
  const now = BigInt(Math.floor(Date.now() / 1000));
  const epoch = previous && previous.epoch >= now ? previous.epoch + 1n : now;
  const values: SnapshotValues = {
    mint,
    epoch,
    priceE12: numbers.priceE12,
    depthE6: numbers.depthE6,
    impactBps: numbers.impactBps,
    concTop10Bps: numbers.concTop10Bps,
    volBps: numbers.volBps,
    poolsCounted: numbers.poolsCounted,
    observedSlot,
    evidenceHash,
  };
  const message = snapshotMessage(p.config, values);
  const start = p.turn++;
  const signers = Array.from(
    { length: p.threshold },
    (_, i) => p.attestors[(start + i) % p.attestors.length] as Keypair,
  );
  const instructions = await p.sdk.submitSnapshot({
    submitter: p.submitter.publicKey,
    config: p.config,
    registry: p.registry,
    values,
    attestations: signers.map((k) => ({
      publicKey: k.publicKey.toBytes(),
      signature: signMessage(k, message),
    })),
  });
  const signature = await send(p.connection, instructions, [p.submitter]);
  return { epoch, signature };
}
