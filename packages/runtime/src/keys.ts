import { Keypair, Transaction, type Connection, type TransactionInstruction } from "@solana/web3.js";
import { createPrivateKey, sign } from "node:crypto";
import { readFileSync } from "node:fs";

const fromBytes = (bytes: number[]): Keypair => Keypair.fromSecretKey(Uint8Array.from(bytes));

/** Reads the Solana CLI keypair format: a JSON array of 64 bytes. */
export function loadKeypair(path: string): Keypair {
  return fromBytes(JSON.parse(readFileSync(path, "utf8")) as number[]);
}

/** Keys held in an environment variable, for hosts without a disk: one keypair, or a list of them. */
export function parseKeypairs(json: string): Keypair[] {
  const value = JSON.parse(json) as number[] | number[][];
  return (Array.isArray(value[0]) ? (value as number[][]) : [value as number[]]).map(fromBytes);
}

/** PKCS#8 wrapper for a raw Ed25519 seed. */
const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

export function signMessage(keypair: Keypair, message: Uint8Array): Uint8Array {
  const key = createPrivateKey({
    key: Buffer.concat([PKCS8_PREFIX, Buffer.from(keypair.secretKey.subarray(0, 32))]),
    format: "der",
    type: "pkcs8",
  });
  return new Uint8Array(sign(null, message, key));
}

/** Sends one transaction and waits for confirmation. The first signer pays. */
export async function send(
  connection: Connection,
  instructions: TransactionInstruction[],
  signers: Keypair[],
): Promise<string> {
  const [payer] = signers;
  if (!payer) throw new Error("a transaction needs a signer");
  const latest = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: payer.publicKey, ...latest }).add(...instructions);
  tx.sign(...signers);
  const signature = await connection.sendRawTransaction(tx.serialize(), {
    preflightCommitment: "confirmed",
  });
  const result = await connection.confirmTransaction({ signature, ...latest }, "confirmed");
  if (result.value.err) throw new Error(`transaction ${signature} failed: ${JSON.stringify(result.value.err)}`);
  return signature;
}
