import { Program, type Idl } from "@anchor-lang/core";
import { encodeMessage } from "@drawbridge/core";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  Ed25519Program,
  SystemProgram,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  type AccountMeta,
  type Connection,
  type PublicKey,
  type TransactionInstruction,
} from "@solana/web3.js";
import BN from "bn.js";
import type { Policy } from "./accounts.js";
import { IDL, PROGRAM_ID } from "./ids.js";
import { ata, pda } from "./pda.js";

export interface SnapshotValues {
  mint: PublicKey;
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

export interface Attestation {
  publicKey: Uint8Array;
  signature: Uint8Array;
}

/** The exact bytes each attestor signs and the oracle program rebuilds. */
export function snapshotMessage(config: PublicKey, v: SnapshotValues): Uint8Array {
  return encodeMessage({
    ...v,
    oracleProgram: PROGRAM_ID.oracle.toBytes(),
    oracleConfig: config.toBytes(),
    mint: v.mint.toBytes(),
  });
}

interface Builder {
  accountsStrict(accounts: Record<string, unknown>): Builder;
  remainingAccounts(accounts: AccountMeta[]): Builder;
  instruction(): Promise<TransactionInstruction>;
}
type Methods = Record<string, (...args: unknown[]) => Builder>;

const bn = (v: bigint): BN => new BN(v.toString());
const readonly = (keys: PublicKey[]): AccountMeta[] =>
  keys.map((pubkey) => ({ pubkey, isSigner: false, isWritable: false }));

const policyArg = (p: Policy) => ({
  ...p,
  maxAgeSlots: bn(p.maxAgeSlots),
  timelockSlots: bn(p.timelockSlots),
  maxTvlE6: bn(p.maxTvlE6),
});

const programs = {
  tokenProgram: TOKEN_PROGRAM_ID,
  associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
  systemProgram: SystemProgram.programId,
};
const { tokenProgram, systemProgram } = programs;

export interface TradeAccounts {
  vault: PublicKey;
  usdcMint: PublicKey;
  tokenMint: PublicKey;
}

function trade({ vault, usdcMint, tokenMint }: TradeAccounts) {
  const pool = pda.pool(tokenMint, usdcMint);
  return {
    vault,
    usdcMint,
    tokenMint,
    vaultToken: ata(vault, tokenMint),
    vaultUsdc: ata(vault, usdcMint),
    pool,
    poolToken: ata(pool, tokenMint),
    poolUsdc: ata(pool, usdcMint),
    swapProgram: PROGRAM_ID.cpmm,
    tokenProgram,
  };
}

export function builders(connection: Connection) {
  const load = (idl: unknown): Methods =>
    new Program(idl as Idl, { connection }).methods as unknown as Methods;
  const loaded = {
    registry: load(IDL.registry),
    oracle: load(IDL.oracle),
    vault: load(IDL.vault),
    queue: load(IDL.queue),
    cpmm: load(IDL.cpmm),
  };
  const call = (program: keyof typeof loaded, method: string, ...args: unknown[]): Builder => {
    const found = loaded[program][method];
    if (!found) throw new Error(`${program} has no instruction ${method}`);
    return found(...args);
  };

  return {
    initRegistry(p: { admin: PublicKey; threshold: number; minStake: bigint; cooldownSlots: bigint }) {
      return call("registry", "initRegistry", p.threshold, bn(p.minStake), bn(p.cooldownSlots))
        .accountsStrict({ admin: p.admin, registry: pda.registry(p.admin), systemProgram })
        .instruction();
    },

    registerAttestor(p: { admin: PublicKey; attestor: PublicKey; stake: bigint }) {
      return call("registry", "registerAttestor", bn(p.stake))
        .accountsStrict({
          admin: p.admin,
          attestor: p.attestor,
          registry: pda.registry(p.admin),
          systemProgram,
        })
        .instruction();
    },

    initOracle(p: {
      admin: PublicKey;
      registry: PublicKey;
      rampSlots: bigint;
      maxObservedLagSlots: bigint;
    }) {
      return call("oracle", "initConfig", bn(p.rampSlots), bn(p.maxObservedLagSlots))
        .accountsStrict({
          admin: p.admin,
          registry: p.registry,
          config: pda.config(p.admin),
          systemProgram,
        })
        .instruction();
    },

    /** Signature instructions first, then the submission that reads them back. */
    async submitSnapshot(p: {
      submitter: PublicKey;
      config: PublicKey;
      registry: PublicKey;
      values: SnapshotValues;
      attestations: Attestation[];
    }): Promise<TransactionInstruction[]> {
      const v = p.values;
      const message = snapshotMessage(p.config, v);
      const signatures = p.attestations.map((a) =>
        Ed25519Program.createInstructionWithPublicKey({
          publicKey: a.publicKey,
          signature: a.signature,
          message,
        }),
      );
      const submit = await call("oracle", "submitSnapshot", {
        mint: v.mint,
        epoch: bn(v.epoch),
        priceE12: bn(v.priceE12),
        depthE6: bn(v.depthE6),
        impactBps: v.impactBps,
        concTop10Bps: v.concTop10Bps,
        volBps: v.volBps,
        poolsCounted: v.poolsCounted,
        observedSlot: bn(v.observedSlot),
        evidenceHash: Array.from(v.evidenceHash),
      })
        .accountsStrict({
          submitter: p.submitter,
          config: p.config,
          registry: p.registry,
          snapshot: pda.snapshot(p.config, v.mint),
          instructions: SYSVAR_INSTRUCTIONS_PUBKEY,
          systemProgram,
        })
        .instruction();
      return [...signatures, submit];
    },

    initPool(p: { creator: PublicKey; tokenMint: PublicKey; usdcMint: PublicKey; feeBps: number }) {
      const pool = pda.pool(p.tokenMint, p.usdcMint);
      return call("cpmm", "initPool", p.feeBps)
        .accountsStrict({
          creator: p.creator,
          tokenMint: p.tokenMint,
          usdcMint: p.usdcMint,
          pool,
          poolToken: ata(pool, p.tokenMint),
          poolUsdc: ata(pool, p.usdcMint),
          ...programs,
        })
        .instruction();
    },

    addLiquidity(p: {
      creator: PublicKey;
      tokenMint: PublicKey;
      usdcMint: PublicKey;
      tokenAmount: bigint;
      usdcAmount: bigint;
    }) {
      const pool = pda.pool(p.tokenMint, p.usdcMint);
      return call("cpmm", "addLiquidity", bn(p.tokenAmount), bn(p.usdcAmount))
        .accountsStrict({
          creator: p.creator,
          pool,
          creatorToken: ata(p.creator, p.tokenMint),
          creatorUsdc: ata(p.creator, p.usdcMint),
          poolToken: ata(pool, p.tokenMint),
          poolUsdc: ata(pool, p.usdcMint),
          tokenProgram,
        })
        .instruction();
    },

    swap(p: {
      user: PublicKey;
      tokenMint: PublicKey;
      usdcMint: PublicKey;
      amountIn: bigint;
      minOut: bigint;
      tokenToUsdc: boolean;
    }) {
      const pool = pda.pool(p.tokenMint, p.usdcMint);
      return call("cpmm", "swap", bn(p.amountIn), bn(p.minOut), p.tokenToUsdc)
        .accountsStrict({
          user: p.user,
          pool,
          userToken: ata(p.user, p.tokenMint),
          userUsdc: ata(p.user, p.usdcMint),
          poolToken: ata(pool, p.tokenMint),
          poolUsdc: ata(pool, p.usdcMint),
          tokenProgram,
        })
        .instruction();
    },

    createVault(p: {
      authority: PublicKey;
      seed: bigint;
      policy: Policy;
      guardian: PublicKey;
      oracleConfig: PublicKey;
      usdcMint: PublicKey;
    }) {
      const vault = pda.vault(p.authority, p.seed);
      return call("vault", "createVault", bn(p.seed), policyArg(p.policy), p.guardian)
        .accountsStrict({
          authority: p.authority,
          oracleConfig: p.oracleConfig,
          usdcMint: p.usdcMint,
          vault,
          sharesMint: pda.shares(vault),
          vaultUsdc: ata(vault, p.usdcMint),
          ...programs,
        })
        .instruction();
    },

    proposeToken(p: { authority: PublicKey; vault: PublicKey; mint: PublicKey }) {
      return call("vault", "proposeToken", p.mint)
        .accountsStrict({
          authority: p.authority,
          vault: p.vault,
          sharesMint: pda.shares(p.vault),
        })
        .instruction();
    },

    applyToken(p: {
      authority: PublicKey;
      vault: PublicKey;
      tokenMint: PublicKey;
      snapshot: PublicKey;
    }) {
      return call("vault", "applyToken")
        .accountsStrict({
          authority: p.authority,
          vault: p.vault,
          tokenMint: p.tokenMint,
          snapshot: p.snapshot,
          vaultToken: ata(p.vault, p.tokenMint),
          ...programs,
        })
        .instruction();
    },

    deposit(p: {
      depositor: PublicKey;
      vault: PublicKey;
      usdcMint: PublicKey;
      amountE6: bigint;
      snapshots: PublicKey[];
    }) {
      const sharesMint = pda.shares(p.vault);
      return call("vault", "deposit", bn(p.amountE6))
        .accountsStrict({
          depositor: p.depositor,
          vault: p.vault,
          usdcMint: p.usdcMint,
          sharesMint,
          vaultUsdc: ata(p.vault, p.usdcMint),
          depositorUsdc: ata(p.depositor, p.usdcMint),
          depositorShares: ata(p.depositor, sharesMint),
          ...programs,
        })
        .remainingAccounts(readonly(p.snapshots))
        .instruction();
    },

    rebalance(
      p: TradeAccounts & {
        authority: PublicKey;
        buy: boolean;
        amountIn: bigint;
        minOut: bigint;
        snapshots: PublicKey[];
      },
    ) {
      return call("vault", "rebalance", p.buy, bn(p.amountIn), bn(p.minOut))
        .accountsStrict({ authority: p.authority, trade: trade(p) })
        .remainingAccounts(readonly(p.snapshots))
        .instruction();
    },

    deleverage(
      p: TradeAccounts & { caller: PublicKey; amountIn: bigint; snapshots: PublicKey[] },
    ) {
      return call("vault", "deleverage", bn(p.amountIn))
        .accountsStrict({
          caller: p.caller,
          trade: trade(p),
          callerUsdc: ata(p.caller, p.usdcMint),
        })
        .remainingAccounts(readonly(p.snapshots))
        .instruction();
    },

    proposePolicy(p: { authority: PublicKey; vault: PublicKey; policy: Policy }) {
      return call("vault", "proposePolicy", policyArg(p.policy))
        .accountsStrict({
          authority: p.authority,
          vault: p.vault,
          sharesMint: pda.shares(p.vault),
        })
        .instruction();
    },

    applyPolicy(p: { authority: PublicKey; vault: PublicKey }) {
      return call("vault", "applyPolicy")
        .accountsStrict({ authority: p.authority, vault: p.vault })
        .instruction();
    },

    setPause(p: { signer: PublicKey; vault: PublicKey; paused: boolean }) {
      return call("vault", "setPause", p.paused)
        .accountsStrict({ signer: p.signer, vault: p.vault })
        .instruction();
    },

    poke(p: { vault: PublicKey; snapshots: PublicKey[] }) {
      return call("vault", "poke")
        .accountsStrict({ vault: p.vault })
        .remainingAccounts(readonly(p.snapshots))
        .instruction();
    },

    initQueue(p: {
      authority: PublicKey;
      vault: PublicKey;
      usdcMint: PublicKey;
      epochLenSlots: bigint;
    }) {
      const queue = pda.queue(p.vault);
      const sharesMint = pda.shares(p.vault);
      return call("queue", "initQueue", bn(p.epochLenSlots))
        .accountsStrict({
          authority: p.authority,
          vault: p.vault,
          sharesMint,
          usdcMint: p.usdcMint,
          queue,
          epoch: pda.epoch(queue, 0n),
          escrowShares: ata(queue, sharesMint),
          escrowUsdc: ata(queue, p.usdcMint),
          ...programs,
        })
        .instruction();
    },

    requestRedeem(p: { owner: PublicKey; vault: PublicKey; currentEpoch: bigint; shares: bigint }) {
      const queue = pda.queue(p.vault);
      const sharesMint = pda.shares(p.vault);
      return call("queue", "requestRedeem", bn(p.shares))
        .accountsStrict({
          owner: p.owner,
          queue,
          epoch: pda.epoch(queue, p.currentEpoch),
          ticket: pda.ticket(queue, p.owner),
          sharesMint,
          ownerShares: ata(p.owner, sharesMint),
          escrowShares: ata(queue, sharesMint),
          tokenProgram,
          systemProgram,
        })
        .instruction();
    },

    cancelRedeem(p: { owner: PublicKey; vault: PublicKey; currentEpoch: bigint }) {
      const queue = pda.queue(p.vault);
      const sharesMint = pda.shares(p.vault);
      return call("queue", "cancel")
        .accountsStrict({
          owner: p.owner,
          queue,
          epoch: pda.epoch(queue, p.currentEpoch),
          ticket: pda.ticket(queue, p.owner),
          sharesMint,
          ownerShares: ata(p.owner, sharesMint),
          escrowShares: ata(queue, sharesMint),
          tokenProgram,
        })
        .instruction();
    },

    settleEpoch(p: {
      caller: PublicKey;
      vault: PublicKey;
      usdcMint: PublicKey;
      currentEpoch: bigint;
      snapshots: PublicKey[];
    }) {
      const queue = pda.queue(p.vault);
      const sharesMint = pda.shares(p.vault);
      return call("queue", "settleEpoch")
        .accountsStrict({
          caller: p.caller,
          queue,
          epoch: pda.epoch(queue, p.currentEpoch),
          nextEpoch: pda.epoch(queue, p.currentEpoch + 1n),
          vault: p.vault,
          sharesMint,
          usdcMint: p.usdcMint,
          vaultUsdc: ata(p.vault, p.usdcMint),
          escrowShares: ata(queue, sharesMint),
          escrowUsdc: ata(queue, p.usdcMint),
          vaultProgram: PROGRAM_ID.vault,
          tokenProgram,
          systemProgram,
        })
        .remainingAccounts(readonly(p.snapshots))
        .instruction();
    },

    /** `epoch` is the ticket's `nextEpoch`: claims are taken in order. */
    claim(p: { owner: PublicKey; vault: PublicKey; usdcMint: PublicKey; epoch: bigint }) {
      const queue = pda.queue(p.vault);
      return call("queue", "claim")
        .accountsStrict({
          owner: p.owner,
          queue,
          epoch: pda.epoch(queue, p.epoch),
          ticket: pda.ticket(queue, p.owner),
          usdcMint: p.usdcMint,
          ownerUsdc: ata(p.owner, p.usdcMint),
          escrowUsdc: ata(queue, p.usdcMint),
          tokenProgram,
        })
        .instruction();
    },
  };
}

export type Builders = ReturnType<typeof builders>;
