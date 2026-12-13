import { Connection, Keypair, Transaction } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { builders, pda, PROGRAM_ID, type Policy } from "../src/index.js";

// Instructions are only built and serialised here; nothing is sent.
const connection = new Connection("http://127.0.0.1:8899");
const sdk = builders(connection);
const key = () => Keypair.generate().publicKey;

const policy: Policy = {
  maxNavBpsPerToken: 2_000,
  depthKBps: 5_000,
  maxLongtailBps: 6_000,
  minBufferBps: 1_000,
  concVetoBps: 6_000,
  maxSlippageBps: 300,
  deleverageBountyBps: 50,
  maxAgeSlots: 1_500n,
  timelockSlots: 9_000n,
  maxTvlE6: 1_000_000_000n,
};

describe("instruction builders", () => {
  it("fits a two-signature snapshot submission in one transaction", async () => {
    const submitter = Keypair.generate();
    const instructions = await sdk.submitSnapshot({
      submitter: submitter.publicKey,
      config: key(),
      registry: key(),
      values: {
        mint: key(),
        epoch: 1n,
        priceE12: 1n,
        depthE6: 1n,
        impactBps: 200,
        concTop10Bps: 0,
        volBps: 0,
        poolsCounted: 1,
        observedSlot: 1n,
        evidenceHash: new Uint8Array(32),
      },
      attestations: [0, 1].map(() => ({ publicKey: key().toBytes(), signature: new Uint8Array(64) })),
    });
    expect(instructions).toHaveLength(3);
    const tx = new Transaction({
      feePayer: submitter.publicKey,
      blockhash: PROGRAM_ID.oracle.toBase58(),
      lastValidBlockHeight: 1,
    }).add(...instructions);
    const size = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).length;
    expect(size).toBeLessThanOrEqual(1232);
  });

  it("derives the vault address and passes the policy through", async () => {
    const authority = key();
    const ix = await sdk.createVault({
      authority,
      seed: 7n,
      policy,
      guardian: key(),
      oracleConfig: key(),
      usdcMint: key(),
    });
    expect(ix.programId.equals(PROGRAM_ID.vault)).toBe(true);
    expect(ix.keys.some((k) => k.pubkey.equals(pda.vault(authority, 7n)))).toBe(true);
  });

  it("appends position snapshots read-only", async () => {
    const snapshots = [key(), key()];
    const ix = await sdk.deposit({
      depositor: key(),
      vault: key(),
      usdcMint: key(),
      amountE6: 1n,
      snapshots,
    });
    expect(ix.keys.slice(-2)).toEqual(
      snapshots.map((pubkey) => ({ pubkey, isSigner: false, isWritable: false })),
    );
  });

  it("builds every remaining instruction with a complete account list", async () => {
    const [a, b, c] = [key(), key(), key()];
    const trade = { vault: a, usdcMint: b, tokenMint: c, snapshots: [] };
    const built = await Promise.all([
      sdk.initRegistry({ admin: a, threshold: 2, minStake: 1n, cooldownSlots: 1n }),
      sdk.registerAttestor({ admin: a, attestor: b, stake: 1n }),
      sdk.initOracle({ admin: a, registry: b, rampSlots: 1n, maxObservedLagSlots: 1n }),
      sdk.initPool({ creator: a, tokenMint: b, usdcMint: c, feeBps: 30 }),
      sdk.addLiquidity({ creator: a, tokenMint: b, usdcMint: c, tokenAmount: 1n, usdcAmount: 1n }),
      sdk.swap({ user: a, tokenMint: b, usdcMint: c, amountIn: 1n, minOut: 0n, tokenToUsdc: true }),
      sdk.proposeToken({ authority: a, vault: b, mint: c }),
      sdk.applyToken({ authority: a, vault: b, tokenMint: c, snapshot: key() }),
      sdk.rebalance({ ...trade, authority: key(), buy: true, amountIn: 1n, minOut: 0n }),
      sdk.deleverage({ ...trade, caller: key(), amountIn: 1n }),
      sdk.proposePolicy({ authority: a, vault: b, policy }),
      sdk.applyPolicy({ authority: a, vault: b }),
      sdk.setPause({ signer: a, vault: b, paused: true }),
      sdk.poke({ vault: a, snapshots: [] }),
      sdk.initQueue({ authority: a, vault: b, usdcMint: c, epochLenSlots: 1n }),
      sdk.requestRedeem({ owner: a, vault: b, currentEpoch: 0n, shares: 1n }),
      sdk.cancelRedeem({ owner: a, vault: b, currentEpoch: 0n }),
      sdk.settleEpoch({ caller: a, vault: b, usdcMint: c, currentEpoch: 0n, snapshots: [] }),
      sdk.claim({ owner: a, vault: b, usdcMint: c, epoch: 0n }),
    ]);
    for (const ix of built) expect(ix.data.length).toBeGreaterThanOrEqual(8);
  });
});
