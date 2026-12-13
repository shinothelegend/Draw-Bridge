/**
 * Attestor loop. For each token: read CoinGecko, compute, keep the evidence, sign, publish.
 * A token whose data cannot be read is skipped, so its on-chain snapshot ages into sell-only.
 *
 *   pnpm attestor:dev            continuous
 *   pnpm attestor:dev -- --once  single pass
 */
import { CoinGeckoClient, endpoints } from "@drawbridge/coingecko";
import { canonicalJson, computeSnapshot, sha256, toHex, type DepthConfig } from "@drawbridge/core";
import {
  databaseUrl,
  env,
  loadCluster,
  loadEnv,
  loadKeypair,
  loadMintMap,
  openDb,
  openStore,
  readJson,
  parseKeypairs,
  repoRoot,
} from "@drawbridge/runtime";
import { Connection, PublicKey } from "@solana/web3.js";
import { existsSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { collect, refreshHoldersChart } from "./collect";
import { discover, type DiscoveryConfig } from "./discover";
import { publish, publisher, type Publisher } from "./publish";

const SERVICE = "attestor";

function chain(): Publisher | null {
  const cluster = loadCluster();
  const dir = join(repoRoot(), env("ATTESTOR_KEY_DIR", "secrets/attestors"));
  const operator = join(repoRoot(), env("OPERATOR_KEY", "secrets/operator.json"));
  const operatorEnv = env("OPERATOR_SECRET");
  const attestorEnv = env("ATTESTOR_SECRETS");
  if (!cluster || !(operatorEnv || existsSync(operator)) || !(attestorEnv || existsSync(dir))) return null;
  return publisher({
    connection: new Connection(env("SOLANA_RPC_URL", cluster.rpcUrl), "confirmed"),
    submitter: operatorEnv ? parseKeypairs(operatorEnv)[0]! : loadKeypair(operator),
    attestors: attestorEnv
      ? parseKeypairs(attestorEnv)
      : readdirSync(dir)
          .filter((f) => f.endsWith(".json"))
          .sort()
          .map((f) => loadKeypair(join(dir, f))),
    threshold: 2,
    config: new PublicKey(cluster.oracleConfig),
    registry: new PublicKey(cluster.registry),
  });
}

async function main(): Promise<void> {
  loadEnv();
  const cg = new CoinGeckoClient({ apiKey: env("COINGECKO_API_KEY") });
  const api = endpoints(cg);
  const store = await openStore(await openDb(databaseUrl()));
  const cfg = readJson<DepthConfig>("config/depth.json");
  const discovery = readJson<DiscoveryConfig>("config/discovery.json");
  const configHash = toHex(await sha256(canonicalJson(cfg)));
  const onchain = chain();
  if (!onchain) console.log("no cluster config or keys: computing and storing only, nothing is published");

  const cycle = async () => {
    const before = cg.calls;
    const mapped = new Map(loadMintMap().map((m) => [m.mainnetMint, m.devnetMint]));
    const watchlist = await discover(api, store, discovery, cfg.quoteMints);
    const mints = [...new Set([...mapped.keys(), ...watchlist])];
    let done = 0;
    const failures: string[] = [];

    for (const mint of mints) {
      try {
        const observedSlot = onchain ? BigInt(await onchain.connection.getSlot("confirmed")) : 0n;
        const evidence = await collect(api, store, mint, cfg, configHash);
        const numbers = computeSnapshot(evidence, cfg);
        if (numbers.priceE12 === 0n) throw new Error("price rounds to zero");
        const body = canonicalJson(evidence);
        const hash = await sha256(body);
        await store.putEvidence(toHex(hash), mint, body);

        const onchainMint = mapped.get(mint) ?? mint;
        const sent = onchain
          ? await publish(onchain, new PublicKey(onchainMint), numbers, hash, observedSlot)
          : null;
        const computedAt = new Date().toISOString();
        await store.putSnapshot({
          mint,
          onchainMint,
          epoch: String(sent?.epoch ?? 0n),
          priceE12: String(numbers.priceE12),
          depthE6: String(numbers.depthE6),
          impactBps: numbers.impactBps,
          concTop10Bps: numbers.concTop10Bps,
          volBps: numbers.volBps,
          poolsCounted: numbers.poolsCounted,
          evidenceHash: toHex(hash),
          observedSlot: String(observedSlot),
          signature: sent?.signature ?? null,
          computedAt,
        });
        if (sent) {
          await store.addActivity({
            id: sent.signature,
            kind: "snapshot",
            vault: null,
            mint,
            detail: evidence.symbol,
            signature: sent.signature,
          });
        }
        await refreshHoldersChart(api, store, mint).catch(() => undefined);
        done++;
        console.log(
          `${evidence.symbol} depth $${(Number(numbers.depthE6) / 1e6).toFixed(0)} ` +
            `top10 ${numbers.concTop10Bps}bps pools ${numbers.poolsCounted}` +
            (sent ? ` tx ${sent.signature}` : ""),
        );
      } catch (e) {
        failures.push(`${mint.slice(0, 6)}: ${(e as Error).message}`);
        console.error(`skipped ${mint}: ${(e as Error).message}`);
      }
    }

    const used = cg.calls - before;
    await store.addCredits(SERVICE, used);
    await store.purgeExpired();
    const message = `${done}/${mints.length} tokens, ${used} credits` +
      (failures.length ? `; ${failures[0]}` : "");
    await store.putHealth(SERVICE, done > 0, message);
    console.log(message);
  };

  if (process.argv.includes("--once")) {
    await cycle();
    await store.close();
    return;
  }

  const port = Number(env("PORT", "8787"));
  createServer((_, res) => {
    void store.health().then((rows) => {
      const self = rows.find((r) => r.service === SERVICE);
      res.writeHead(self?.ok ? 200 : 503, { "content-type": "application/json" });
      res.end(JSON.stringify(self ?? { service: SERVICE, ok: 0 }));
    });
  }).listen(port);

  const interval = Number(env("ATTEST_INTERVAL_S", "240")) * 1000;
  for (;;) {
    const started = Date.now();
    await cycle().catch(async (e) => {
      console.error((e as Error).message);
      await store.putHealth(SERVICE, false, (e as Error).message);
    });
    await new Promise((r) => setTimeout(r, Math.max(1_000, interval - (Date.now() - started))));
  }
}

await main();
