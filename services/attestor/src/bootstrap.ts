/**
 * Sets up a devnet deployment from live data. Safe to run again: finished steps are skipped.
 *
 *   1. operator and attestor keys (under secrets/, never committed)
 *   2. registry, attestors, oracle config
 *   3. tokens chosen from the live watchlist, each mirrored by a devnet test mint and pool
 *      seeded with that token's measured counter-side liquidity
 *   4. a vault, its exit queue, a test-USDC deposit and buys within the caps
 */
import { CoinGeckoClient, endpoints } from "@drawbridge/coingecko";
import {
  amountForValue,
  canonicalJson,
  computeSnapshot,
  sha256,
  toHex,
  type DepthConfig,
  type SnapshotNumbers,
} from "@drawbridge/core";
import {
  databaseUrl,
  env,
  loadEnv,
  loadKeypair,
  loadMintMap,
  openDb,
  openStore,
  readJson,
  repoRoot,
  send,
  type ClusterConfig,
  type MintMapEntry,
} from "@drawbridge/runtime";
import {
  ata,
  builders,
  fetchAccount,
  pda,
  PROGRAM_ID,
  valuate,
  type DepthSnapshot,
  type Policy,
  type Registry,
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
import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { collect } from "./collect";
import { discover, type DiscoveryConfig } from "./discover";
import { publish, publisher } from "./publish";

interface VaultConfig {
  name: string;
  seed: string;
  epochLenSlots: number;
  tokens: number;
  policy: Record<keyof Policy, number | string>;
  oracle: { rampSlots: string; maxObservedLagSlots: string };
  registry: { threshold: number; minStakeLamports: string; cooldownSlots: string };
}

const USD = 1_000_000n;

/** Loads a keypair, creating it on first use. */
function keypair(relative: string): Keypair {
  const path = join(repoRoot(), relative);
  if (existsSync(path)) return loadKeypair(path);
  const made = Keypair.generate();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(Array.from(made.secretKey)), { mode: 0o600 });
  return made;
}

function write(relative: string, value: unknown): void {
  writeFileSync(join(repoRoot(), relative), `${JSON.stringify(value, null, 2)}\n`);
}

async function main(): Promise<void> {
  loadEnv();
  const cluster = env("CLUSTER", "devnet") as ClusterConfig["cluster"];
  if (cluster === "mainnet-beta") throw new Error("the bootstrap creates test mints: not for mainnet");
  const rpcUrl = env("SOLANA_RPC_URL", cluster === "devnet" ? "https://api.devnet.solana.com" : "http://127.0.0.1:8899");
  const connection = new Connection(rpcUrl, "confirmed");

  const operator = keypair("secrets/operator.json");
  const guardian = keypair("secrets/guardian.json");
  const attestors = [1, 2, 3].map((i) => keypair(`secrets/attestors/attestor-${i}.json`));
  const me = operator.publicKey;

  for (const [name, id] of Object.entries(PROGRAM_ID)) {
    const info = await connection.getAccountInfo(id);
    if (!info?.executable) throw new Error(`${name} program ${id.toBase58()} is not deployed on ${cluster}`);
  }
  const balance = await connection.getBalance(me);
  if (balance < 0.3e9) {
    throw new Error(`operator ${me.toBase58()} holds ${balance / 1e9} SOL; send at least 0.3`);
  }

  const cfg = readJson<VaultConfig>("config/vault.json");
  const depthCfg = readJson<DepthConfig>("config/depth.json");
  const sdk = builders(connection);
  const exists = async (key: PublicKey) => (await connection.getAccountInfo(key)) !== null;
  const run = (instructions: Parameters<typeof send>[1], signers: Keypair[] = []) =>
    send(connection, instructions, [operator, ...signers]);

  // Registry and attestors
  const registry = pda.registry(me);
  if (!(await exists(registry))) {
    await run([
      await sdk.initRegistry({
        admin: me,
        threshold: cfg.registry.threshold,
        minStake: BigInt(cfg.registry.minStakeLamports),
        cooldownSlots: BigInt(cfg.registry.cooldownSlots),
      }),
    ]);
  }
  const registered = await fetchAccount<Registry>(connection, "registry", "Registry", registry);
  const stake = BigInt(cfg.registry.minStakeLamports);
  for (const attestor of attestors) {
    if (registered?.attestors.some((a) => a.key.equals(attestor.publicKey))) continue;
    // The attestor posts its own stake, so it is funded first in the same transaction.
    await run(
      [
        SystemProgram.transfer({
          fromPubkey: me,
          toPubkey: attestor.publicKey,
          lamports: Number(stake) + (await connection.getMinimumBalanceForRentExemption(0)),
        }),
        await sdk.registerAttestor({ admin: me, attestor: attestor.publicKey, stake }),
      ],
      [attestor],
    );
  }

  const config = pda.config(me);
  if (!(await exists(config))) {
    await run([
      await sdk.initOracle({
        admin: me,
        registry,
        rampSlots: BigInt(cfg.oracle.rampSlots),
        maxObservedLagSlots: BigInt(cfg.oracle.maxObservedLagSlots),
      }),
    ]);
  }

  const createMint = async (mint: Keypair, decimals: number) => {
    if (await exists(mint.publicKey)) return;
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
  };
  const usdc = keypair("secrets/mints/usdc.json");
  await createMint(usdc, 6);
  const usdcMint = usdc.publicKey;

  // The web app's test-USDC faucet: its own key, holding only test tokens and fee money.
  const faucet = keypair("secrets/faucet.json").publicKey;
  if ((await connection.getBalance(faucet)) < 0.01e9) {
    await run([SystemProgram.transfer({ fromPubkey: me, toPubkey: faucet, lamports: 0.05e9 })]);
  }
  const held = await getAccount(connection, ata(faucet, usdcMint)).then((a) => a.amount, () => 0n);
  if (held < 1_000_000n * USD) {
    await run([
      createAssociatedTokenAccountIdempotentInstruction(me, ata(faucet, usdcMint), faucet, usdcMint),
      createMintToInstruction(usdcMint, ata(faucet, usdcMint), me, 10_000_000n * USD - held),
    ]);
  }

  // Tokens, from live data
  const api = endpoints(new CoinGeckoClient({ apiKey: env("COINGECKO_API_KEY") }));
  const store = await openStore(await openDb(databaseUrl()));
  const configHash = toHex(await sha256(canonicalJson(depthCfg)));
  const measure = async (mint: string) => {
    const observedSlot = BigInt(await connection.getSlot("confirmed"));
    const evidence = await collect(api, store, mint, depthCfg, configHash);
    const numbers = computeSnapshot(evidence, depthCfg);
    const body = canonicalJson(evidence);
    const hash = await sha256(body);
    await store.putEvidence(toHex(hash), mint, body);
    return { evidence, numbers, hash, observedSlot };
  };

  const known = loadMintMap();
  const candidates = known.length
    ? known.map((m) => m.mainnetMint)
    : await discover(api, store, readJson<DiscoveryConfig>("config/discovery.json"), depthCfg.quoteMints);
  const chosen: { entry: MintMapEntry; numbers: SnapshotNumbers; hash: Uint8Array; observedSlot: bigint }[] = [];
  for (const mainnetMint of candidates) {
    if (chosen.length >= cfg.tokens) break;
    const m = await measure(mainnetMint).catch((e: Error) => {
      console.log(`skipped ${mainnetMint}: ${e.message}`);
      return null;
    });
    if (!m) continue;
    // A listed token needs some depth, a sane concentration and a price the pool can express.
    if (m.numbers.depthE6 < 500n * USD || m.numbers.concTop10Bps > Number(cfg.policy.concVetoBps)) continue;
    const slug = m.evidence.symbol.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
    const testMint = keypair(`secrets/mints/${slug}-${mainnetMint.slice(0, 6)}.json`);
    await createMint(testMint, m.evidence.decimals);
    chosen.push({
      entry: {
        mainnetMint,
        devnetMint: testMint.publicKey.toBase58(),
        symbol: m.evidence.symbol,
        decimals: m.evidence.decimals,
      },
      numbers: m.numbers,
      hash: m.hash,
      observedSlot: m.observedSlot,
    });
  }
  if (!chosen.length) throw new Error("no watchlist token meets the listing bar");
  write("config/mint_map.json", chosen.map((c) => c.entry));

  // Pools, sized to the liquidity actually measured
  for (const { entry, numbers } of chosen) {
    const tokenMint = new PublicKey(entry.devnetMint);
    const pool = pda.pool(tokenMint, usdcMint);
    if (!(await exists(pool))) {
      await run([await sdk.initPool({ creator: me, tokenMint, usdcMint, feeBps: 30 })]);
    }
    if ((await getAccount(connection, ata(pool, usdcMint))).amount > 0n) continue;
    const usdcAmount = numbers.pools.filter((p) => !p.excluded).reduce((sum, p) => sum + p.quoteE6, 0n);
    const tokenAmount = amountForValue(usdcAmount, numbers.priceE12, entry.decimals);
    await run([
      createAssociatedTokenAccountIdempotentInstruction(me, ata(me, tokenMint), me, tokenMint),
      createAssociatedTokenAccountIdempotentInstruction(me, ata(me, usdcMint), me, usdcMint),
      createMintToInstruction(tokenMint, ata(me, tokenMint), me, tokenAmount),
      createMintToInstruction(usdcMint, ata(me, usdcMint), me, usdcAmount),
      await sdk.addLiquidity({ creator: me, tokenMint, usdcMint, tokenAmount, usdcAmount }),
    ]);
  }

  // First signed snapshots
  const oracle = publisher({ connection, submitter: operator, attestors, threshold: 2, config, registry });
  const publishAll = async () => {
    for (const c of chosen) {
      const m = await measure(c.entry.mainnetMint);
      await publish(oracle, new PublicKey(c.entry.devnetMint), m.numbers, m.hash, m.observedSlot);
      c.numbers = m.numbers;
    }
  };
  await publishAll();

  // Vault and queue
  const seed = BigInt(cfg.seed);
  const vaultAddress = pda.vault(me, seed);
  const policy: Policy = {
    maxNavBpsPerToken: Number(cfg.policy.maxNavBpsPerToken),
    depthKBps: Number(cfg.policy.depthKBps),
    maxLongtailBps: Number(cfg.policy.maxLongtailBps),
    minBufferBps: Number(cfg.policy.minBufferBps),
    concVetoBps: Number(cfg.policy.concVetoBps),
    maxSlippageBps: Number(cfg.policy.maxSlippageBps),
    deleverageBountyBps: Number(cfg.policy.deleverageBountyBps),
    maxAgeSlots: BigInt(cfg.policy.maxAgeSlots),
    timelockSlots: BigInt(cfg.policy.timelockSlots),
    maxTvlE6: BigInt(cfg.policy.maxTvlE6),
  };
  if (!(await exists(vaultAddress))) {
    await run([
      await sdk.createVault({
        authority: me,
        seed,
        policy,
        guardian: guardian.publicKey,
        oracleConfig: config,
        usdcMint,
      }),
    ]);
  }
  const readVault = async () => {
    const v = await fetchAccount<Vault>(connection, "vault", "Vault", vaultAddress);
    if (!v) throw new Error("vault missing after creation");
    return v;
  };
  for (const { entry } of chosen) {
    const tokenMint = new PublicKey(entry.devnetMint);
    if ((await readVault()).positions.some((p) => p.mint.equals(tokenMint))) continue;
    await run([
      await sdk.proposeToken({ authority: me, vault: vaultAddress, mint: tokenMint }),
      await sdk.applyToken({
        authority: me,
        vault: vaultAddress,
        tokenMint,
        snapshot: pda.snapshot(config, tokenMint),
      }),
    ]);
  }
  if (!(await exists(pda.queue(vaultAddress)))) {
    await run([
      await sdk.initQueue({
        authority: me,
        vault: vaultAddress,
        usdcMint,
        epochLenSlots: BigInt(cfg.epochLenSlots),
      }),
    ]);
  }

  // Test-USDC deposit sized so the depth caps matter, then buys inside every limit
  let vault = await readVault();
  if (vault.bufferE6 === 0n && vault.positions.every((p) => p.amount === 0n)) {
    await publishAll();
    const totalDepth = chosen.reduce((sum, c) => sum + c.numbers.depthE6, 0n);
    const deposit = ((totalDepth * 2n) / (1_000n * USD) + 1n) * 1_000n * USD;
    const amount = deposit < policy.maxTvlE6 ? deposit : policy.maxTvlE6;
    const snapshots = vault.positions.map((p) => p.snapshot);
    await run([
      createAssociatedTokenAccountIdempotentInstruction(me, ata(me, usdcMint), me, usdcMint),
      createMintToInstruction(usdcMint, ata(me, usdcMint), me, amount),
      await sdk.deposit({ depositor: me, vault: vaultAddress, usdcMint, amountE6: amount, snapshots }),
    ]);

    for (let i = 0; i < vault.positions.length; i++) {
      vault = await readVault();
      const marks = await Promise.all(
        vault.positions.map(async (p) =>
          (await fetchAccount<DepthSnapshot>(connection, "oracle", "DepthSnapshot", p.snapshot))!,
        ),
      );
      const val = valuate(vault, marks, BigInt(await connection.getSlot("confirmed")));
      const mark = val.positions[i]!;
      // Four fifths of the cap, within what the long-tail and buffer limits still allow.
      const longtail = (val.spotNavE6 * BigInt(policy.maxLongtailBps)) / 10_000n -
        val.positions.reduce((sum, p) => sum + p.spotE6, 0n);
      const spare = vault.bufferE6 - (val.spotNavE6 * BigInt(policy.minBufferBps)) / 10_000n;
      const size = [(mark.capE6 * 8n) / 10n, (longtail * 9n) / 10n, spare].reduce((a, b) => (a < b ? a : b));
      if (size < USD) continue;
      await run([
        await sdk.rebalance({
          authority: me,
          vault: vaultAddress,
          usdcMint,
          tokenMint: mark.mint,
          buy: true,
          amountIn: size,
          minOut: 0n,
          snapshots,
        }),
      ]).catch((e: Error) => console.log(`buy of ${chosen[i]?.entry.symbol} rejected: ${e.message.split("\n")[0]}`));
    }
  }

  write(`config/cluster.${cluster}.json`, {
    cluster,
    rpcUrl: cluster === "devnet" ? "https://api.devnet.solana.com" : rpcUrl,
    registry: registry.toBase58(),
    oracleConfig: config.toBase58(),
    usdcMint: usdcMint.toBase58(),
    vaults: [{ address: vaultAddress.toBase58(), name: cfg.name, seed: cfg.seed }],
  } satisfies ClusterConfig);
  await store.close();
  console.log(`vault ${vaultAddress.toBase58()} ready with ${chosen.map((c) => c.entry.symbol).join(", ")}`);
}

await main();
