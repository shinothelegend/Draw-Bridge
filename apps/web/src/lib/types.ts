/** Shapes the API returns. Big integers travel as decimal strings. */
export type TokenStatus = "Open" | "Capped" | "Raised" | "Sealed";

export interface ChainSnapshot {
  address: string;
  epoch: string;
  priceE12: string;
  /** Depth the programs act on now: ramped, and zero once stale. */
  depthE6: string;
  targetDepthE6: string;
  impactBps: number;
  concTop10Bps: number;
  evidenceHash: string;
  lastSlot: string;
  ageSlots: string;
  signers: number;
}

export interface WatchRow {
  mint: string;
  onchainMint: string;
  mapped: boolean;
  symbol: string;
  name: string;
  imageUrl: string | null;
  priceE12: string;
  depthE6: string;
  impactBps: number;
  concTop10Bps: number;
  volBps: number;
  poolsCounted: number;
  evidenceHash: string;
  signature: string | null;
  computedAt: string;
}

export interface Watchlist {
  rows: WatchRow[];
  fetchedAt: string | null;
}

export interface HistoryPoint {
  at: string;
  depthE6: string;
  priceE12: string;
}

export interface TokenDetail extends WatchRow {
  history: HistoryPoint[];
  evidence: { body: string; createdAt: string; expiresAt: string } | null;
  holdersChart: { points: [number, number][]; fetchedAt: string } | null;
  chain: ChainSnapshot | null;
}

export interface PositionView {
  mint: string;
  mainnetMint: string | null;
  symbol: string;
  decimals: number;
  amount: string;
  priceE12: string;
  spotE6: string;
  exitE6: string;
  depthE6: string;
  capE6: string;
  concTop10Bps: number;
  impactBps: number;
  stale: boolean;
  ageSlots: string;
  status: TokenStatus;
  snapshot: string;
}

export interface PolicyView {
  maxNavBpsPerToken: number;
  depthKBps: number;
  maxLongtailBps: number;
  minBufferBps: number;
  concVetoBps: number;
  maxSlippageBps: number;
  deleverageBountyBps: number;
  maxAgeSlots: string;
  timelockSlots: string;
  maxTvlE6: string;
}

export interface EpochView {
  id: string;
  endSlot: string;
  sharesRequested: string;
  sharesFilled: string;
  usdcFilled: string;
  settled: boolean;
}

export interface VaultView {
  address: string;
  name: string;
  authority: string;
  usdcMint: string;
  sharesMint: string;
  slot: string;
  spotNavE6: string;
  exitNavE6: string;
  bufferE6: string;
  shortfallE6: string;
  supply: string;
  paused: boolean;
  fresh: boolean;
  policy: PolicyView;
  pendingPolicy: { policy: PolicyView; etaSlot: string } | null;
  positions: PositionView[];
  queue: { address: string; currentEpoch: EpochView; past: EpochView[] } | null;
}

export interface VaultList {
  cluster: string;
  vaults: VaultView[];
  fetchedAt: string;
}

export interface AttestorView {
  key: string;
  stakeLamports: string;
  active: boolean;
  slashed: boolean;
  sinceSlot: string;
}

export interface AttestorSet {
  registry: string | null;
  threshold: number;
  attestors: AttestorView[];
}

export interface ActivityItem {
  id: string;
  kind: string;
  vault: string | null;
  mint: string | null;
  detail: string;
  signature: string | null;
  at: string;
}

export interface Deployment {
  cluster: string;
  rpcUrl: string;
  deployed: boolean;
  programs: { name: string; address: string }[];
  registry: string | null;
  oracleConfig: string | null;
  usdcMint: string | null;
}
