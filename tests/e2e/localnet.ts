/**
 * The client, attestor publishing and keeper code against the compiled programs on a local
 * validator (see scripts/validator.sh). All figures are arbitrary test inputs; nothing here
 * is stored or displayed.
 */
import assert from "node:assert/strict";
import type { SnapshotNumbers } from "@drawbridge/core";
import { openDb, openStore, send } from "@drawbridge/runtime";
import {
  ata,
  builders,
  fetchAccount,
  pda,
  valuate,
  type DepthSnapshot,
  type Epoch,
  type Policy,
  type Queue,
  type Ticket,
  type Vault,
} from "@drawbridge/sdk";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createInitializeMint2Instruction,
  createMintToInstruction,
  getAccount,
  getMinimumBalanceForRentExemptMint,
  MINT_SIZE,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram } from "@solana/web3.js";
import { publish, publisher } from "../../services/attestor/src/publish.js";
import { keepVault, type Ctx } from "../../services/keeper/src/keep.js";

const USD = 1_000_000n;
const connection = new Connection("http://127.0.0.1:8899", "confirmed");
const sdk = builders(connection);
const operator = Keypair.generate();
const me = operator.publicKey;
const attestors = [1, 2, 3].map(() => Keypair.generate());
const run = (instructions: Parameters<typeof send>[1], signers: Keypair[] = []) =>
  send(connection, instructions, [operator, ...signers]);
const slot = async () => BigInt(await connection.getSlot("confirmed"));
const waitForSlot = async (target: bigint) => {
  while ((await slot()) < target) await new Promise((r) => setTimeout(r, 400));
};
const step = (name: string) => console.log(`ok  ${name}`);

const policy: Policy = {
  maxNavBpsPerToken: 5_000,
  depthKBps: 10_000,
  maxLongtailBps: 8_000,
  minBufferBps: 1_000,
  concVetoBps: 6_000,
  maxSlippageBps: 300,
  deleverageBountyBps: 30,
  maxAgeSlots: 1_500n,
  timelockSlots: 500n,
  maxTvlE6: 10_000_000n * USD,
};

await connection.confirmTransaction(
  await connection.requestAirdrop(me, 100 * LAMPORTS_PER_SOL),
  "confirmed",
);

const registry = pda.registry(me);
await run([await sdk.initRegistry({ admin: me, threshold: 2, minStake: 20_000_000n, cooldownSlots: 100n })]);
for (const a of attestors) {
  await run(
    [
      SystemProgram.transfer({ fromPubkey: me, toPubkey: a.publicKey, lamports: 30_000_000 }),
      await sdk.registerAttestor({ admin: me, attestor: a.publicKey, stake: 20_000_000n }),
    ],
    [a],
  );
}
const config = pda.config(me);
await run([await sdk.initOracle({ admin: me, registry, rampSlots: 0n, maxObservedLagSlots: 300n })]);
step("registry, three attestors, oracle");

const usdc = Keypair.generate();
const token = Keypair.generate();
for (const [mint, decimals] of [[usdc, 6], [token, 6]] as const) {
  await run(
    [
      SystemProgram.createAccount({
        fromPubkey: me,
        newAccountPubkey: mint.publicKey,
        space: MINT_SIZE,
        lamports: await getMinimumBalanceForRentExemptMint(connection),
        programId: TOKEN_PROGRAM_ID,
      }),
      createInitializeMint2Instruction(mint.publicKey, decimals, me, null),
    ],
    [mint],
  );
}
const usdcMint = usdc.publicKey;
const tokenMint = token.publicKey;
await run([await sdk.initPool({ creator: me, tokenMint, usdcMint, feeBps: 30 })]);
await run([
  ...[tokenMint, usdcMint].map((m) =>
    createAssociatedTokenAccountIdempotentInstruction(me, ata(me, m), me, m),
  ),
  createMintToInstruction(tokenMint, ata(me, tokenMint), me, 500_000n * USD),
  createMintToInstruction(usdcMint, ata(me, usdcMint), me, 600_000n * USD),
  await sdk.addLiquidity({
    creator: me,
    tokenMint,
    usdcMint,
    tokenAmount: 500_000n * USD,
    usdcAmount: 500_000n * USD,
  }),
]);
step("mints and pool");

const oracle = publisher({ connection, submitter: operator, attestors, threshold: 2, config, registry });
const numbers: SnapshotNumbers = {
  priceE12: 1_000_000_000_000n,
  depthE6: 8_000n * USD,
  impactBps: 200,
  concTop10Bps: 1_500,
  concHaircutBps: 10_000,
  volBps: 500,
  poolsCounted: 1,
  pools: [],
};
const attest = async () => publish(oracle, tokenMint, numbers, new Uint8Array(32).fill(7), await slot());
await attest();
const snapshotKey = pda.snapshot(config, tokenMint);
const snapshot = async () =>
  (await fetchAccount<DepthSnapshot>(connection, "oracle", "DepthSnapshot", snapshotKey))!;
assert.equal((await snapshot()).targetDepthE6, numbers.depthE6);
assert.equal((await snapshot()).signersBitmap.toString(2).split("1").length - 1, 2);
step("quorum snapshot published and decoded");

const vaultKey = pda.vault(me, 1n);
await run([
  await sdk.createVault({ authority: me, seed: 1n, policy, guardian: me, oracleConfig: config, usdcMint }),
]);
await run([
  await sdk.proposeToken({ authority: me, vault: vaultKey, mint: tokenMint }),
  await sdk.applyToken({ authority: me, vault: vaultKey, tokenMint, snapshot: snapshotKey }),
]);
await run([await sdk.initQueue({ authority: me, vault: vaultKey, usdcMint, epochLenSlots: 40n })]);
const vault = async () => (await fetchAccount<Vault>(connection, "vault", "Vault", vaultKey))!;
const snapshots = [snapshotKey];
await run([
  await sdk.deposit({ depositor: me, vault: vaultKey, usdcMint, amountE6: 10_000n * USD, snapshots }),
]);
await run([
  await sdk.rebalance({
    authority: me,
    vault: vaultKey,
    usdcMint,
    tokenMint,
    buy: true,
    amountIn: 4_000n * USD,
    minOut: 0n,
    snapshots,
  }),
]);
let state = await vault();
assert.equal(state.bufferE6, 6_000n * USD);
assert.equal(state.positions[0]!.status, "Open");
assert.deepEqual(state.policy, policy);
step("vault created, funded and bought within caps");

await attest();
const store = await openStore(await openDb(":memory:"));
const ctx: Ctx = { connection, operator, sdk, store };

await run([
  await sdk.proposePolicy({ authority: me, vault: vaultKey, policy: { ...policy, maxNavBpsPerToken: 2_000 } }),
]);
const before = (await vault()).positions[0]!.amount;
await keepVault(ctx, new PublicKey(vaultKey));
state = await vault();
assert.ok(state.positions[0]!.amount < before, "keeper sold");
assert.equal((await store.activity(10))[0]?.kind, "deleverage");
step("tighter policy, keeper deleveraged");

const queueKey = pda.queue(vaultKey);
const shares = pda.shares(vaultKey);
const epoch = async (id: bigint) =>
  (await fetchAccount<Epoch>(connection, "queue", "Epoch", pda.epoch(queueKey, id)))!;
let current = (await fetchAccount<Queue>(connection, "queue", "Queue", queueKey))!.currentEpoch;
if ((await slot()) >= (await epoch(current)).endSlot) {
  // Nothing was requested, so the redeemer rolls the empty epoch first.
  await attest();
  await run([
    await sdk.settleEpoch({ caller: me, vault: vaultKey, usdcMint, currentEpoch: current, snapshots }),
  ]);
  current += 1n;
}
await run([await sdk.requestRedeem({ owner: me, vault: vaultKey, currentEpoch: current, shares: 1_000n * USD })]);
const ticket = () =>
  fetchAccount<Ticket>(connection, "queue", "Ticket", pda.ticket(queueKey, me));
assert.equal((await ticket())!.shares, 1_000n * USD);
await waitForSlot((await epoch(current)).endSlot);
await attest();
await keepVault(ctx, new PublicKey(vaultKey));
const settled = await epoch(current);
assert.equal(settled.settled, true);
assert.equal(settled.sharesFilled, 1_000n * USD);
step("redemption requested and settled by the keeper");

const usdcBefore = (await getAccount(connection, ata(me, usdcMint))).amount;
await run([await sdk.claim({ owner: me, vault: vaultKey, usdcMint, epoch: current })]);
const paid = (await getAccount(connection, ata(me, usdcMint))).amount - usdcBefore;
assert.equal(paid, settled.usdcFilled);

state = await vault();
const val = valuate(state, [await snapshot()], await slot());
assert.ok(val.exitNavE6 < val.spotNavE6);
assert.equal((await getAccount(connection, ata(me, shares))).amount, 9_000n * USD);
step("claimed at Exit-NAV");

await store.close();
console.log("all local end-to-end checks passed");
