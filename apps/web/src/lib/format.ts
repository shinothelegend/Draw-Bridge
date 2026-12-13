import { scaledToDecimal } from "@drawbridge/core";

const usdWhole = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const usdCents = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });

export const fromE6 = (v: string | bigint): number => Number(v) / 1e6;

/** Cents below $1,000, whole dollars above. */
export const usd = (e6: string | bigint): string => {
  const n = fromE6(e6);
  return Math.abs(n) < 1_000 ? usdCents.format(n) : usdWhole.format(n);
};

export const usdShort = (e6: string | bigint): string => `$${compact.format(fromE6(e6))}`;

/** Long-tail prices need significant digits, not decimal places. */
export const price = (e12: string | bigint): string => {
  const n = Number(e12) / 1e12;
  return n >= 1
    ? usdCents.format(n)
    : `$${n.toLocaleString("en-US", { maximumSignificantDigits: 4 })}`;
};

export const pct = (bps: number, digits = 1): string => `${(bps / 100).toFixed(digits)}%`;

export const units = (amount: string | bigint, decimals: number): string =>
  Number(scaledToDecimal(BigInt(amount), decimals)).toLocaleString("en-US", { maximumFractionDigits: 2 });

export const short = (address: string): string => `${address.slice(0, 4)}…${address.slice(-4)}`;

export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86_400)}d ago`;
}

/** Slots are about 0.4 seconds; good enough for a countdown, not for accounting. */
export function slotsToText(slots: bigint): string {
  const s = Math.max(0, Math.round(Number(slots) * 0.4));
  if (s < 90) return `${s}s`;
  if (s < 5400) return `${Math.round(s / 60)} min`;
  return `${(s / 3600).toFixed(1)} h`;
}

export const explorer = (kind: "address" | "tx", id: string, cluster: string): string =>
  `https://explorer.solana.com/${kind}/${id}${cluster === "mainnet-beta" ? "" : `?cluster=${cluster === "localnet" ? "custom" : cluster}`}`;
