/**
 * Keeper loop, permissionless except for one devnet-only chore:
 *   - sells down positions the program marks as over limit, and raises unpaid redemptions;
 *   - settles redemption epochs that have requests;
 *   - records status changes on chain;
 *   - (devnet) swaps the test pools to the attested price, using test mints it controls.
 */
import {
  databaseUrl,
  env,
  loadCluster,
  loadEnv,
  loadKeypair,
  parseKeypairs,
  openDb,
  openStore,
  repoRoot,
} from "@drawbridge/runtime";
import { builders } from "@drawbridge/sdk";
import { Connection, PublicKey } from "@solana/web3.js";
import { join } from "node:path";
import { keepVault, type Ctx } from "./keep";

const SERVICE = "keeper";

async function main(): Promise<void> {
  loadEnv();
  const cluster = loadCluster();
  if (!cluster) throw new Error("config/cluster.<name>.json is missing: run the bootstrap script first");
  const connection = new Connection(env("SOLANA_RPC_URL", cluster.rpcUrl), "confirmed");
  const ctx: Ctx = {
    connection,
    operator: env("OPERATOR_SECRET")
      ? parseKeypairs(env("OPERATOR_SECRET"))[0]!
      : loadKeypair(join(repoRoot(), env("OPERATOR_KEY", "secrets/operator.json"))),
    sdk: builders(connection),
    store: await openStore(await openDb(databaseUrl())),
  };
  const interval = Number(env("KEEPER_INTERVAL_S", "30")) * 1000;

  for (;;) {
    const failures: string[] = [];
    for (const v of cluster.vaults) {
      await keepVault(ctx, new PublicKey(v.address)).catch((e: Error) => {
        failures.push(`${v.name}: ${e.message.split("\n")[0]}`);
        console.error(e.message);
      });
    }
    await ctx.store.putHealth(SERVICE, !failures.length, failures[0] ?? `${cluster.vaults.length} vaults`);
    if (process.argv.includes("--once")) break;
    await new Promise((r) => setTimeout(r, interval));
  }
  await ctx.store.close();
}

await main();
