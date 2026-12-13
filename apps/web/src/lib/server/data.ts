/** Everything the pages and API routes read: the services' store and the chain. Server only. */
import "server-only";
import {
  databaseUrl,
  env,
  loadCluster,
  loadEnv,
  loadMintMap,
  openDb,
  openStore,
  type ClusterConfig,
  type SnapshotRow,
  type Store,
  type TokenRow,
} from "@drawbridge/runtime";
import {
  fetchAccount,
  pda,
  PROGRAM_ID,
  valuate,
  type DepthSnapshot,
  type Epoch,
  type Queue,
  type Registry,
  type Vault,
} from "@drawbridge/sdk";
import { effectiveDepth, toHex } from "@drawbridge/core";
import { getMint } from "@solana/spl-token";
import { Connection, PublicKey } from "@solana/web3.js";
import type {
  ActivityItem,
  AttestorSet,
  ChainSnapshot,
  Deployment,
  EpochView,
  PolicyView,
  TokenDetail,
  VaultList,
  VaultView,
  Watchlist,
  WatchRow,
} from "../types";

loadEnv();

let storePromise: Promise<Store> | null = null;
const store = (): Promise<Store> =>
  (storePromise ??= openDb(databaseUrl())
    .then((db) => openStore(db))
    // A failed connection is tried again on the next request, not remembered.
    .catch((e: unknown) => {
      storePromise = null;
      throw e;
    }));

const rpcUrl = (cluster: ClusterConfig | null): string =>
  env("SOLANA_RPC_URL", cluster?.rpcUrl ?? "https://api.devnet.solana.com");

/** Short-lived memo so that one page view does not repeat the same RPC calls. */
const memo = new Map<string, { at: number; value: Promise<unknown> }>();
function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as Promise<T>;
  const value = load().catch((e: unknown) => {
    memo.delete(key);
    throw e;
  });
  memo.set(key, { at: Date.now(), value });
  return value;
}

export function deployment(): Deployment {
  const cluster = loadCluster();
  return {
    cluster: cluster?.cluster ?? env("CLUSTER", "devnet"),
    // Public endpoint only: a private RPC URL may carry a key and must stay on the server.
    rpcUrl: cluster?.rpcUrl ?? "https://api.devnet.solana.com",
    deployed: cluster !== null,
    programs: Object.entries(PROGRAM_ID).map(([name, id]) => ({ name, address: id.toBase58() })),
    registry: cluster?.registry ?? null,
    oracleConfig: cluster?.oracleConfig ?? null,
    usdcMint: cluster?.usdcMint ?? null,
  };
}

function watchRow(s: SnapshotRow, token: TokenRow | undefined): WatchRow {
  return {
    mint: s.mint,
    onchainMint: s.onchainMint,
    mapped: s.onchainMint !== s.mint,
    symbol: token?.symbol ?? s.mint.slice(0, 4),
    name: token?.name ?? "",
    imageUrl: token?.imageUrl ?? null,
    priceE12: s.priceE12,
    depthE6: s.depthE6,
    impactBps: Number(s.impactBps),
    concTop10Bps: Number(s.concTop10Bps),
    volBps: Number(s.volBps),
    poolsCounted: Number(s.poolsCounted),
    evidenceHash: s.evidenceHash,
    signature: s.signature,
    computedAt: s.computedAt,
  };
}

export async function watchlist(): Promise<Watchlist> {
  const db = await store();
  const [snapshots, tokens] = await Promise.all([db.latestSnapshots(), db.tokens()]);
  const bySymbol = new Map(tokens.map((t) => [t.mint, t]));
  const rows = snapshots
    .map((s) => watchRow(s, bySymbol.get(s.mint)))
    .sort((a, b) => Number(BigInt(b.depthE6) - BigInt(a.depthE6)));
  const fetchedAt = rows.reduce<string | null>(
    (latest, r) => (!latest || r.computedAt > latest ? r.computedAt : latest),
    null,
  );
  return { rows, fetchedAt };
}

const DEFAULT_MAX_AGE_SLOTS = 1_500n;

async function chainSnapshot(onchainMint: string): Promise<ChainSnapshot | null> {
  const cluster = loadCluster();
  if (!cluster) return null;
  return cached(`snapshot:${onchainMint}`, 5_000, async () => {
    const connection = new Connection(rpcUrl(cluster), "confirmed");
    const address = pda.snapshot(new PublicKey(cluster.oracleConfig), new PublicKey(onchainMint));
    const [s, slot] = await Promise.all([
      fetchAccount<DepthSnapshot>(connection, "oracle", "DepthSnapshot", address),
      connection.getSlot("confirmed"),
    ]);
    if (!s) return null;
    const now = BigInt(slot);
    return {
      address: address.toBase58(),
      epoch: String(s.epoch),
      priceE12: String(s.priceE12),
      depthE6: String(
        effectiveDepth(s.baseDepthE6, s.targetDepthE6, s.rampStartSlot, s.lastSlot, now, s.rampSlots,
          DEFAULT_MAX_AGE_SLOTS),
      ),
      targetDepthE6: String(s.targetDepthE6),
      impactBps: s.impactBps,
      concTop10Bps: s.concTop10Bps,
      evidenceHash: toHex(Uint8Array.from(s.evidenceHash)),
      lastSlot: String(s.lastSlot),
      ageSlots: String(now > s.lastSlot ? now - s.lastSlot : 0n),
      signers: s.signersBitmap.toString(2).split("1").length - 1,
    };
  });
}

export async function tokenDetail(mint: string): Promise<TokenDetail | null> {
  const { rows } = await watchlist();
  const row = rows.find((r) => r.mint === mint);
  if (!row) return null;
  const db = await store();
  const [history, evidence, chart, chain] = await Promise.all([
    db.history(mint),
    db.evidence(row.evidenceHash),
    db.cached<[number | string, number][]>(`holders-chart:${mint}`),
    chainSnapshot(row.onchainMint).catch(() => null),
  ]);
  // The chart cache wraps the series with its source URL.
  const series = (chart?.value as unknown as { value?: [number | string, number][] } | undefined)?.value;
  return {
    ...row,
    history: history.map((h) => ({ at: h.computedAt, depthE6: h.depthE6, priceE12: h.priceE12 })),
    evidence,
    holdersChart:
      chart && series
        ? {
            points: series.map(([t, n]) => [
              typeof t === "number" ? t * (t < 1e12 ? 1000 : 1) : Date.parse(t),
              n,
            ]),
            fetchedAt: chart.fetchedAt,
          }
        : null,
    chain,
  };
}

export async function evidence(hash: string) {
  return (await store()).evidence(hash);
}

const policyView = (p: Vault["policy"]): PolicyView => ({
  ...p,
  maxAgeSlots: String(p.maxAgeSlots),
  timelockSlots: String(p.timelockSlots),
  maxTvlE6: String(p.maxTvlE6),
});

const epochView = (e: Epoch): EpochView => ({
  id: String(e.id),
  endSlot: String(e.endSlot),
  sharesRequested: String(e.sharesRequested),
  sharesFilled: String(e.sharesFilled),
  usdcFilled: String(e.usdcFilled),
  settled: e.settled,
});

async function readVault(connection: Connection, address: string, name: string): Promise<VaultView | null> {
  const key = new PublicKey(address);
  const vault = await fetchAccount<Vault>(connection, "vault", "Vault", key);
  if (!vault) return null;
  const snapshots = await Promise.all(
    vault.positions.map(async (p) => {
      const s = await fetchAccount<DepthSnapshot>(connection, "oracle", "DepthSnapshot", p.snapshot);
      if (!s) throw new Error("position snapshot account is missing");
      return s;
    }),
  );
  const queueKey = pda.queue(key);
  const [slot, shares, queue, tokens] = await Promise.all([
    connection.getSlot("confirmed"),
    getMint(connection, vault.sharesMint),
    fetchAccount<Queue>(connection, "queue", "Queue", queueKey),
    store().then((db) => db.tokens()),
  ]);
  const epoch = (id: bigint) =>
    fetchAccount<Epoch>(connection, "queue", "Epoch", pda.epoch(queueKey, id));

  let queueView: VaultView["queue"] = null;
  if (queue) {
    const ids = Array.from({ length: 6 }, (_, i) => queue.currentEpoch - BigInt(i + 1)).filter((i) => i >= 0n);
    const [current, ...past] = await Promise.all([epoch(queue.currentEpoch), ...ids.map(epoch)]);
    if (current) {
      queueView = {
        address: queueKey.toBase58(),
        currentEpoch: epochView(current),
        past: past.filter((e): e is Epoch => e !== null).map(epochView),
      };
    }
  }

  const map = new Map(loadMintMap().map((m) => [m.devnetMint, m]));
  const val = valuate(vault, snapshots, BigInt(slot));
  return {
    address,
    name,
    authority: vault.authority.toBase58(),
    usdcMint: vault.usdcMint.toBase58(),
    sharesMint: vault.sharesMint.toBase58(),
    slot: String(slot),
    spotNavE6: String(val.spotNavE6),
    exitNavE6: String(val.exitNavE6),
    bufferE6: String(val.bufferE6),
    shortfallE6: String(vault.shortfallE6),
    supply: String(shares.supply),
    paused: vault.paused,
    fresh: val.fresh,
    policy: policyView(vault.policy),
    pendingPolicy: vault.pendingPolicy
      ? { policy: policyView(vault.pendingPolicy), etaSlot: String(vault.pendingPolicyEta) }
      : null,
    positions: val.positions.map((p, i) => {
      const devnetMint = p.mint.toBase58();
      const entry = map.get(devnetMint);
      return {
        mint: devnetMint,
        mainnetMint: entry?.mainnetMint ?? null,
        symbol: entry?.symbol ?? tokens.find((t) => t.mint === devnetMint)?.symbol ?? devnetMint.slice(0, 4),
        decimals: p.decimals,
        amount: String(p.amount),
        priceE12: String(p.priceE12),
        spotE6: String(p.spotE6),
        exitE6: String(p.exitE6),
        depthE6: String(p.depthE6),
        capE6: String(p.capE6),
        concTop10Bps: p.concTop10Bps,
        impactBps: p.impactBps,
        stale: p.stale,
        ageSlots: String(p.ageSlots),
        status: p.status,
        snapshot: vault.positions[i]!.snapshot.toBase58(),
      };
    }),
    queue: queueView,
  };
}

export function vaultList(): Promise<VaultList> {
  return cached("vaults", 5_000, async () => {
    const cluster = loadCluster();
    const fetchedAt = new Date().toISOString();
    if (!cluster) return { cluster: env("CLUSTER", "devnet"), vaults: [], fetchedAt };
    const connection = new Connection(rpcUrl(cluster), "confirmed");
    const vaults = await Promise.all(cluster.vaults.map((v) => readVault(connection, v.address, v.name)));
    return { cluster: cluster.cluster, vaults: vaults.filter((v): v is VaultView => v !== null), fetchedAt };
  });
}

export function attestorSet(): Promise<AttestorSet> {
  return cached("attestors", 15_000, async () => {
    const cluster = loadCluster();
    const empty = { registry: cluster?.registry ?? null, threshold: 0, attestors: [] };
    if (!cluster) return empty;
    const connection = new Connection(rpcUrl(cluster), "confirmed");
    const r = await fetchAccount<Registry>(connection, "registry", "Registry", new PublicKey(cluster.registry));
    if (!r) return empty;
    return {
      registry: cluster.registry,
      threshold: r.threshold,
      attestors: r.attestors.map((a) => ({
        key: a.key.toBase58(),
        stakeLamports: String(a.stake),
        active: a.active,
        slashed: a.slashed,
        sinceSlot: String(a.sinceSlot),
      })),
    };
  });
}

export async function activity(limit = 30, vault?: string): Promise<ActivityItem[]> {
  const db = await store();
  if (!vault) return db.activity(limit);
  // Keeper records are joined with the chain's own history, which includes depositors' actions.
  const [recorded, signatures] = await Promise.all([
    db.activity(limit, vault),
    cached(`signatures:${vault}`, 10_000, async () => {
      const cluster = loadCluster();
      if (!cluster) return [];
      return new Connection(rpcUrl(cluster), "confirmed").getSignaturesForAddress(new PublicKey(vault), {
        limit,
      });
    }).catch(() => []),
  ]);
  const known = new Set(recorded.map((a) => a.signature));
  const others = signatures
    .filter((s) => !known.has(s.signature) && !s.err && s.blockTime)
    .map((s) => ({
      id: s.signature,
      kind: "transaction",
      vault,
      mint: null,
      detail: "",
      signature: s.signature,
      at: new Date(s.blockTime! * 1000).toISOString(),
    }));
  return [...recorded, ...others].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

export interface Freshness {
  attestor: { ok: boolean; at: string } | null;
}

export async function freshness(): Promise<Freshness> {
  const rows = await (await store()).health();
  const a = rows.find((r) => r.service === "attestor");
  return { attestor: a ? { ok: Number(a.ok) === 1, at: a.at } : null };
}
