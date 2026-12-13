/** Deployed addresses and the devnet mint mapping, both written by the bootstrap script. */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { env, readJson, repoRoot } from "./env";

export interface ClusterConfig {
  cluster: "devnet" | "localnet" | "mainnet-beta";
  rpcUrl: string;
  registry: string;
  oracleConfig: string;
  usdcMint: string;
  vaults: { address: string; name: string; seed: string }[];
}

/** A devnet test mint standing in for a mainnet token whose data drives it. */
export interface MintMapEntry {
  mainnetMint: string;
  devnetMint: string;
  symbol: string;
  decimals: number;
}

export function loadCluster(name = env("CLUSTER", "devnet")): ClusterConfig | null {
  const file = `config/cluster.${name}.json`;
  return existsSync(join(/*turbopackIgnore: true*/ repoRoot(), file)) ? readJson<ClusterConfig>(file) : null;
}

export function loadMintMap(): MintMapEntry[] {
  return existsSync(join(/*turbopackIgnore: true*/ repoRoot(), "config/mint_map.json"))
    ? readJson<MintMapEntry[]>("config/mint_map.json")
    : [];
}
