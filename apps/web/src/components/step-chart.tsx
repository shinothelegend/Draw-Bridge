"use client";

import { useEffect, useRef, useState } from "react";

export interface ChartPoint {
  t: number;
  v: number;
}

export type ChartFormat = "usd" | "count";

const fmt = (v: number, format: ChartFormat) =>
  format === "usd"
    ? `$${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(v)}`
    : new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(v);
const when = (t: number) =>
  new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

const HEIGHT = 200;
const PAD = { left: 56, right: 8, top: 8, bottom: 20 };

/** One series of readings. Each holds until the next, so the line steps. */
export function StepChart({ points, label, format }: { points: ChartPoint[]; label: string; format: ChartFormat }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  if (points.length < 2) {
    return (
      <p className="plate p-4 text-bone-2">
        {points[0] ? `One reading so far: ${fmt(points[0].v, format)}.` : "No readings yet."}
      </p>
    );
  }

  const first = points[0]!.t;
  const last = points[points.length - 1]!.t;
  const values = points.map((p) => p.v);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const margin = (hi - lo || hi || 1) * 0.1;
  const min = Math.max(0, lo - margin);
  const max = hi + margin;
  const x = (t: number) => PAD.left + ((t - first) / (last - first || 1)) * (width - PAD.left - PAD.right);
  const y = (v: number) => PAD.top + (1 - (v - min) / (max - min)) * (HEIGHT - PAD.top - PAD.bottom);
  const path = points
    .map((p, i) => (i === 0 ? `M${x(p.t)} ${y(p.v)}` : `H${x(p.t)}V${y(p.v)}`))
    .join("");
  const active = hover === null ? null : points[hover];

  const seek = (clientX: number) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect) return;
    const t = first + ((clientX - rect.left - PAD.left) / (width - PAD.left - PAD.right)) * (last - first);
    let i = points.length - 1;
    while (i > 0 && points[i]!.t > t) i--;
    setHover(i);
  };

  return (
    <figure className="plate p-3">
      <div ref={box} className="relative" style={{ height: HEIGHT }}>
        {width > 0 && (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            tabIndex={0}
            aria-label={`${label}: ${fmt(values[values.length - 1]!, format)} latest, from ${fmt(lo, format)} to ${fmt(hi, format)}`}
            className="num touch-pan-y text-xs"
            onPointerMove={(e) => seek(e.clientX)}
            onPointerLeave={() => setHover(null)}
            onBlur={() => setHover(null)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault();
              const from = hover ?? points.length - 1;
              setHover(Math.min(points.length - 1, Math.max(0, from + (e.key === "ArrowLeft" ? -1 : 1))));
            }}
          >
            {[min, (min + max) / 2, max].map((v) => (
              <g key={v}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} className="stroke-rule" />
                <text x={PAD.left - 8} y={y(v) + 4} textAnchor="end" className="fill-bone-3">
                  {fmt(v, format)}
                </text>
              </g>
            ))}
            <text x={PAD.left} y={HEIGHT - 4} className="fill-bone-3">
              {when(first)}
            </text>
            <text x={width - PAD.right} y={HEIGHT - 4} textAnchor="end" className="fill-bone-3">
              {when(last)}
            </text>
            <path d={path} fill="none" strokeWidth="2" className="stroke-brass" />
            {active && (
              <g>
                <line x1={x(active.t)} x2={x(active.t)} y1={PAD.top} y2={HEIGHT - PAD.bottom} className="stroke-rule-strong" />
                <circle cx={x(active.t)} cy={y(active.v)} r="4" className="fill-brass stroke-slate" strokeWidth="2" />
              </g>
            )}
          </svg>
        )}
      </div>
      <figcaption aria-live="polite" className="num mt-1 min-h-5 text-xs text-bone-2">
        {active ? `${fmt(active.v, format)} at ${when(active.t)}` : ""}
      </figcaption>
      <details className="mt-1">
        <summary className="label cursor-pointer py-2">Readings as a table</summary>
        <div className="max-h-56 overflow-auto overscroll-contain">
          <table className="table num text-xs">
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col" className="r">
                  {label}
                </th>
              </tr>
            </thead>
            <tbody>
              {[...points].reverse().map((p) => (
                <tr key={p.t}>
                  <td>{when(p.t)}</td>
                  <td className="r">{fmt(p.v, format)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
