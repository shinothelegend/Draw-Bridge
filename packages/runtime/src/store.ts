/**
 * What the services record and the web API reads. Raw CoinGecko inputs (evidence bundles and
 * cached series) expire within 24 hours; derived snapshot values mirror what is on chain.
 */
import type { Db } from "./db.js";

export const EVIDENCE_TTL_MS = 24 * 3_600_000;

export interface SnapshotRow {
  mint: string;
  /** Address the snapshot is published under: a devnet test mint where one is mapped. */
  onchainMint: string;
  epoch: string;
  priceE12: string;
  depthE6: string;
  impactBps: number;
  concTop10Bps: number;
  volBps: number;
  poolsCounted: number;
  evidenceHash: string;
  observedSlot: string;
  signature: string | null;
  computedAt: string;
}

export interface TokenRow {
  mint: string;
  symbol: string;
  name: string;
  imageUrl: string | null;
  decimals: number;
  updatedAt: string;
}

export interface ActivityRow {
  id: string;
  kind: string;
  vault: string | null;
  mint: string | null;
  detail: string;
  signature: string | null;
  at: string;
}

export interface HealthRow {
  service: string;
  ok: number;
  message: string;
  at: string;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS evidence (hash TEXT PRIMARY KEY, mint TEXT NOT NULL,
     body TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS snapshots (mint TEXT NOT NULL, onchain_mint TEXT NOT NULL,
     epoch TEXT NOT NULL, price_e12 TEXT NOT NULL, depth_e6 TEXT NOT NULL, impact_bps INTEGER NOT NULL,
     conc_top10_bps INTEGER NOT NULL, vol_bps INTEGER NOT NULL, pools_counted INTEGER NOT NULL,
     evidence_hash TEXT NOT NULL, observed_slot TEXT NOT NULL, signature TEXT,
     computed_at TEXT NOT NULL, PRIMARY KEY (mint, computed_at))`,
  `CREATE TABLE IF NOT EXISTS tokens (mint TEXT PRIMARY KEY, symbol TEXT NOT NULL, name TEXT NOT NULL,
     image_url TEXT, decimals INTEGER NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, body TEXT NOT NULL,
     fetched_at TEXT NOT NULL, expires_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS activity (id TEXT PRIMARY KEY, kind TEXT NOT NULL, vault TEXT,
     mint TEXT, detail TEXT NOT NULL, signature TEXT, at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS health (service TEXT PRIMARY KEY, ok INTEGER NOT NULL,
     message TEXT NOT NULL, at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS credits (at TEXT NOT NULL, service TEXT NOT NULL, calls INTEGER NOT NULL)`,
];

const SNAPSHOT_COLUMNS = `mint, onchain_mint AS "onchainMint", epoch, price_e12 AS "priceE12",
  depth_e6 AS "depthE6", impact_bps AS "impactBps", conc_top10_bps AS "concTop10Bps",
  vol_bps AS "volBps", pools_counted AS "poolsCounted", evidence_hash AS "evidenceHash",
  observed_slot AS "observedSlot", signature, computed_at AS "computedAt"`;
const TOKEN_COLUMNS = `mint, symbol, name, image_url AS "imageUrl", decimals, updated_at AS "updatedAt"`;

export async function openStore(db: Db, now: () => Date = () => new Date()) {
  for (const statement of SCHEMA) await db.run(statement);
  const iso = (offsetMs = 0) => new Date(now().getTime() + offsetMs).toISOString();

  return {
    async putEvidence(hash: string, mint: string, body: string): Promise<void> {
      await db.run(
        `INSERT INTO evidence (hash, mint, body, created_at, expires_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (hash) DO NOTHING`,
        [hash, mint, body, iso(), iso(EVIDENCE_TTL_MS)],
      );
    },
    async evidence(hash: string) {
      const rows = await db.all<{ body: string; createdAt: string; expiresAt: string }>(
        `SELECT body, created_at AS "createdAt", expires_at AS "expiresAt"
         FROM evidence WHERE hash = ? AND expires_at > ?`,
        [hash, iso()],
      );
      return rows[0] ?? null;
    },
    async purgeExpired(): Promise<void> {
      await db.run(`DELETE FROM evidence WHERE expires_at <= ?`, [iso()]);
      await db.run(`DELETE FROM cache WHERE expires_at <= ?`, [iso()]);
    },

    async putSnapshot(s: SnapshotRow): Promise<void> {
      await db.run(
        `INSERT INTO snapshots (mint, onchain_mint, epoch, price_e12, depth_e6, impact_bps,
           conc_top10_bps, vol_bps, pools_counted, evidence_hash, observed_slot, signature, computed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (mint, computed_at) DO NOTHING`,
        [s.mint, s.onchainMint, s.epoch, s.priceE12, s.depthE6, s.impactBps, s.concTop10Bps,
         s.volBps, s.poolsCounted, s.evidenceHash, s.observedSlot, s.signature, s.computedAt],
      );
    },
    latestSnapshots(): Promise<SnapshotRow[]> {
      return db.all<SnapshotRow>(
        `SELECT ${SNAPSHOT_COLUMNS} FROM snapshots s WHERE computed_at =
           (SELECT MAX(computed_at) FROM snapshots t WHERE t.mint = s.mint)`,
      );
    },
    /** Oldest first. */
    async history(mint: string, limit = 500): Promise<SnapshotRow[]> {
      const rows = await db.all<SnapshotRow>(
        `SELECT ${SNAPSHOT_COLUMNS} FROM snapshots WHERE mint = ? ORDER BY computed_at DESC LIMIT ?`,
        [mint, limit],
      );
      return rows.reverse();
    },

    async putToken(t: Omit<TokenRow, "updatedAt">): Promise<void> {
      await db.run(
        `INSERT INTO tokens (mint, symbol, name, image_url, decimals, updated_at)
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (mint) DO UPDATE SET symbol = excluded.symbol,
           name = excluded.name, image_url = excluded.image_url, decimals = excluded.decimals,
           updated_at = excluded.updated_at`,
        [t.mint, t.symbol, t.name, t.imageUrl, t.decimals, iso()],
      );
    },
    tokens(): Promise<TokenRow[]> {
      return db.all<TokenRow>(`SELECT ${TOKEN_COLUMNS} FROM tokens ORDER BY symbol`);
    },

    async putCache(key: string, value: unknown, fetchedAt: string, ttlMs: number): Promise<void> {
      await db.run(
        `INSERT INTO cache (key, body, fetched_at, expires_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (key) DO UPDATE SET body = excluded.body, fetched_at = excluded.fetched_at,
           expires_at = excluded.expires_at`,
        [key, JSON.stringify(value), fetchedAt, iso(Math.min(ttlMs, EVIDENCE_TTL_MS))],
      );
    },
    async cached<T>(key: string): Promise<{ value: T; fetchedAt: string } | null> {
      const rows = await db.all<{ body: string; fetchedAt: string }>(
        `SELECT body, fetched_at AS "fetchedAt" FROM cache WHERE key = ? AND expires_at > ?`,
        [key, iso()],
      );
      return rows[0] ? { value: JSON.parse(rows[0].body) as T, fetchedAt: rows[0].fetchedAt } : null;
    },

    async addActivity(a: Omit<ActivityRow, "at">): Promise<void> {
      await db.run(
        `INSERT INTO activity (id, kind, vault, mint, detail, signature, at)
         VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        [a.id, a.kind, a.vault, a.mint, a.detail, a.signature, iso()],
      );
    },
    activity(limit = 50, vault?: string): Promise<ActivityRow[]> {
      return db.all<ActivityRow>(
        `SELECT id, kind, vault, mint, detail, signature, at FROM activity
         ${vault ? "WHERE vault = ?" : ""} ORDER BY at DESC LIMIT ?`,
        vault ? [vault, limit] : [limit],
      );
    },

    async putHealth(service: string, ok: boolean, message: string): Promise<void> {
      await db.run(
        `INSERT INTO health (service, ok, message, at) VALUES (?, ?, ?, ?)
         ON CONFLICT (service) DO UPDATE SET ok = excluded.ok, message = excluded.message,
           at = excluded.at`,
        [service, ok ? 1 : 0, message, iso()],
      );
    },
    health(): Promise<HealthRow[]> {
      return db.all<HealthRow>(`SELECT service, ok, message, at FROM health`);
    },

    async addCredits(service: string, calls: number): Promise<void> {
      await db.run(`INSERT INTO credits (at, service, calls) VALUES (?, ?, ?)`, [iso(), service, calls]);
    },
    async creditsSince(since: string): Promise<number> {
      const rows = await db.all<{ total: number | string | null }>(
        `SELECT SUM(calls) AS total FROM credits WHERE at >= ?`,
        [since],
      );
      return Number(rows[0]?.total ?? 0);
    },
    close: () => db.close(),
  };
}

export type Store = Awaited<ReturnType<typeof openStore>>;
