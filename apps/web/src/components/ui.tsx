import { clsx } from "clsx";
import type { ReactNode } from "react";
import { explorer, short } from "@/lib/format";
import type { TokenStatus } from "@/lib/types";

/** Each state has its own mark as well as its colour. */
const MARKS: Record<TokenStatus, { colour: string; text: string; path: string }> = {
  Open: { colour: "bg-open", text: "text-open", path: "M1 9h10" },
  Capped: { colour: "bg-capped", text: "text-capped", path: "M1 9h10M2 6l8-2" },
  Raised: { colour: "bg-raised", text: "text-raised", path: "M1 10h10M2 9l6-8" },
  Sealed: { colour: "bg-sealed", text: "text-sealed-text", path: "M2 1v10M6 1v10M10 1v10M1 4h10M1 8h10" },
};

export function StateTag({ status }: { status: TokenStatus }) {
  const m = MARKS[status];
  return (
    <span className={clsx("inline-flex items-center gap-1.5 text-[0.8125rem] font-medium", m.text)}>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d={m.path} />
      </svg>
      {status}
    </span>
  );
}

/**
 * The staff gauge: a graduated rule, as painted on a quay wall. The bar is the position and the
 * dark mark is its cap, both on a scale ending at `max`.
 */
export function StaffGauge({
  value,
  cap,
  max,
  status = "Open",
  label,
}: {
  value: number;
  cap?: number;
  max: number;
  status?: TokenStatus;
  label: string;
}) {
  const scale = max > 0 ? max : 1;
  const at = (n: number) => `${Math.min(100, Math.max(0, (n / scale) * 100))}%`;
  return (
    <div role="img" aria-label={label} className="w-full min-w-24">
      <div className="relative h-2.5 rounded-full bg-well">
        <div className={clsx("fill absolute inset-y-0 left-0 rounded-full", MARKS[status].colour)} style={{ width: at(value) }} />
        {cap !== undefined && (
          <div className="absolute -top-1.5 -bottom-1.5 w-1 rounded-full bg-ink ring-1 ring-white" style={{ left: at(cap) }} />
        )}
      </div>
      <svg className="block h-1.5 w-full text-ink-3" preserveAspectRatio="none" viewBox="0 0 100 6" aria-hidden="true">
        {Array.from({ length: 21 }, (_, i) => (
          <line key={i} x1={i * 5} x2={i * 5} y1="0" y2={i % 5 === 0 ? 6 : 3} stroke="currentColor" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
    </div>
  );
}

export interface Reading {
  label: string;
  value: ReactNode;
  note?: ReactNode;
}

/** Readings on one plate, split by hairlines, like a load-rating plate. */
export function Nameplate({ readings }: { readings: Reading[] }) {
  return (
    <dl className="plate grid grid-cols-2 gap-px overflow-hidden md:grid-flow-col md:auto-cols-fr md:grid-cols-none">
      {readings.map((r, i) => (
        <div key={r.label} className="rise bg-white/50 p-4" style={{ "--i": i } as React.CSSProperties}>
          <dt className="label">{r.label}</dt>
          <dd className="num mt-1 text-xl">{r.value}</dd>
          {r.note && <dd className="mt-0.5 text-[0.8125rem] text-ink-3">{r.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function Address({ value, cluster, kind = "address" }: { value: string; cluster: string; kind?: "address" | "tx" }) {
  return (
    <a className="num link text-[0.8125rem]" href={explorer(kind, value, cluster)} target="_blank" rel="noreferrer" title={value}>
      {short(value)}
    </a>
  );
}

export function Empty({ line, children }: { line: string; children?: ReactNode }) {
  return (
    <div className="plate flex flex-col items-start gap-3 p-6">
      <p className="text-ink-2">{line}</p>
      {children}
    </div>
  );
}

export function Section({ title, aside, children, id }: { title: ReactNode; aside?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section className="mt-12" id={id}>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-2xl">{title}</h2>
        {aside && <div className="text-[0.8125rem] text-ink-3">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

export function TokenMark({ symbol, name }: { symbol: string; name?: string }) {
  return (
    <span className="flex flex-col">
      <span className="font-medium">{symbol}</span>
      {name && <span className="max-w-40 truncate text-xs text-ink-3">{name}</span>}
    </span>
  );
}
