import { BorshAccountsCoder, type Idl } from "@anchor-lang/core";
import { PublicKey, type Connection } from "@solana/web3.js";
import BN from "bn.js";
import { IDL, PROGRAM_ID } from "./ids.js";

export type ProgramName = keyof typeof IDL;
export type TokenStatus = "Open" | "Capped" | "Raised" | "Sealed";

export interface Attestor {
  key: PublicKey;
  stake: bigint;
  active: boolean;
  slashed: boolean;
  sinceSlot: bigint;
  exitSlot: bigint;
}

export interface Registry {
  admin: PublicKey;
  threshold: number;
  minStake: bigint;
  cooldownSlots: bigint;
  attestors: Attestor[];
}

export interface OracleConfig {
  admin: PublicKey;
  registry: PublicKey;
  rampSlots: bigint;
  maxObservedLagSlots: bigint;
}

export interface DepthSnapshot {
  config: PublicKey;
  mint: PublicKey;
  epoch: bigint;
  priceE12: bigint;
  baseDepthE6: bigint;
  targetDepthE6: bigint;
  rampStartSlot: bigint;
  rampSlots: bigint;
  impactBps: number;
  concTop10Bps: number;
  volBps: number;
  poolsCounted: number;
  evidenceHash: number[];
  lastSlot: bigint;
  signersBitmap: number;
}

export interface Policy {
  maxNavBpsPerToken: number;
  depthKBps: number;
  maxLongtailBps: number;
  minBufferBps: number;
  concVetoBps: number;
  maxSlippageBps: number;
  deleverageBountyBps: number;
  maxAgeSlots: bigint;
  timelockSlots: bigint;
  maxTvlE6: bigint;
}

export interface Position {
  mint: PublicKey;
  snapshot: PublicKey;
  decimals: number;
  amount: bigint;
  status: TokenStatus;
  lastDeleverageSlot: bigint;
}

export interface Vault {
  authority: PublicKey;
  guardian: PublicKey;
  oracleConfig: PublicKey;
  usdcMint: PublicKey;
  sharesMint: PublicKey;
  seed: bigint;
  policy: Policy;
  pendingPolicy: Policy | null;
  pendingPolicyEta: bigint;
  pendingToken: { mint: PublicKey; etaSlot: bigint } | null;
  bufferE6: bigint;
  shortfallE6: bigint;
  paused: boolean;
  positions: Position[];
}

export interface Pool {
  creator: PublicKey;
  tokenMint: PublicKey;
  usdcMint: PublicKey;
  feeBps: number;
}

export interface Queue {
  vault: PublicKey;
  sharesMint: PublicKey;
  usdcMint: PublicKey;
  epochLenSlots: bigint;
  currentEpoch: bigint;
}

export interface Epoch {
  queue: PublicKey;
  id: bigint;
  startSlot: bigint;
  endSlot: bigint;
  sharesRequested: bigint;
  sharesFilled: bigint;
  usdcFilled: bigint;
  exitNavE6: bigint;
  supply: bigint;
  settled: boolean;
}

export interface Ticket {
  queue: PublicKey;
  owner: PublicKey;
  shares: bigint;
  nextEpoch: bigint;
}

const camel = (key: string): string => key.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
const capitalise = (key: string): string => key.charAt(0).toUpperCase() + key.slice(1);

/** Anchor's decoded values (BN, snake_case, `{ Variant: {} }` enums) as plain TypeScript. */
function plain(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (BN.isBN(value)) return BigInt(value.toString());
  if (value instanceof PublicKey || value instanceof Uint8Array) return value;
  if (Array.isArray(value)) return value.map(plain);
  const entries = Object.entries(value);
  const [first] = entries;
  if (entries.length === 1 && first && isUnit(first[1])) return capitalise(first[0]);
  return Object.fromEntries(entries.map(([k, v]) => [camel(k), plain(v)]));
}

const isUnit = (v: unknown): boolean =>
  v !== null && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype && Object.keys(v).length === 0;

const coders = new Map<ProgramName, BorshAccountsCoder>();

function coder(program: ProgramName): BorshAccountsCoder {
  let found = coders.get(program);
  if (!found) {
    found = new BorshAccountsCoder(IDL[program] as unknown as Idl);
    coders.set(program, found);
  }
  return found;
}

export function decode<T>(program: ProgramName, account: string, data: Uint8Array): T {
  return plain(coder(program).decode(account, Buffer.from(data))) as T;
}

/** Returns null when the account does not exist; throws when another program owns it. */
export async function fetchAccount<T>(
  connection: Connection,
  program: ProgramName,
  account: string,
  address: PublicKey,
): Promise<T | null> {
  const info = await connection.getAccountInfo(address);
  if (!info) return null;
  if (!info.owner.equals(PROGRAM_ID[program])) {
    throw new Error(`${address.toBase58()} is not owned by ${program}`);
  }
  return decode<T>(program, account, info.data);
}
