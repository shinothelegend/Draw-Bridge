"use client";

import { useEffect, useRef, useState } from "react";
import type { TokenStatus } from "@/lib/types";
import { place, stateAt } from "./crossing";

/** Angles that have a rendered frame, from down (buys cross) to fully raised. */
const ANGLES = [0, 9, 18, 27, 36, 45, 54, 62];
const TARGET: Record<TokenStatus, number> = { Open: 0, Capped: 9, Raised: 36, Sealed: 62 };
const frame = (angle: number) => `/art/bridge-${angle}.webp`;
const rails = (angle: number) => `/art/bridge-front-${angle}.webp`;
const PIPS = [0, 1, 2];

/**
 * The drawbridge diorama. The leaves stand at the angle of a real state: the page arrives with the
 * bridge raised and lowers it to whatever the data calls for. Pips cross in an endless line, on
 * foot while the deck is down and with a leap while it is up.
 */
export function Bridge({ status, label }: { status: TokenStatus; label: string }) {
  const [angle, setAngle] = useState(62);
  const target = TARGET[status];
  const standing = useRef(angle);
  const walkers = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    standing.current = angle;
  }, [angle]);

  useEffect(() => {
    let timer = 0;
    let cancelled = false;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const load = (src: string) =>
      new Promise<void>((done) => {
        const img = new Image();
        img.onload = img.onerror = () => done();
        img.src = src;
      });
    void (async () => {
      // Every frame between here and there is fetched before the leaves move.
      const from = ANGLES.indexOf(angle);
      const to = ANGLES.indexOf(target);
      const step = to > from ? 1 : -1;
      const path = still ? [target] : Array.from({ length: Math.abs(to - from) }, (_, i) => ANGLES[from + step * (i + 1)]!);
      await Promise.all(path.flatMap((a) => [load(frame(a)), load(rails(a))]));
      const next = (i: number) => {
        if (cancelled || i >= path.length) return;
        setAngle(path[i]!);
        timer = window.setTimeout(() => next(i + 1), 85);
      };
      next(0);
    })();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // Only a change of state moves the bridge.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // One Pip, standing on the left bank.
      place(walkers.current[0], { x: -2.3, y: 0.21, frame: 0, tilt: 0, opacity: 1, above: false });
      return;
    }
    let raf = 0;
    const tick = (now: number) => {
      for (const i of PIPS) place(walkers.current[i], stateAt(now / 1000, i / PIPS.length, standing.current));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="bob relative isolate">
      {/* eslint-disable @next/next/no-img-element */}
      <img
        src={frame(angle)}
        alt={label}
        width={1200}
        height={640}
        fetchPriority="high"
        draggable={false}
        className="block h-auto w-full drop-shadow-[0_28px_24px_rgb(15_70_120_/_0.22)] select-none"
      />
      {PIPS.map((i) => (
        <div key={i} ref={(el) => void (walkers.current[i] = el)} className="walker" aria-hidden="true" style={{ opacity: 0 }} />
      ))}
      {/* The near railings, drawn again so that whoever is crossing passes behind them. */}
      <img src={rails(angle)} alt="" width={1200} height={640} draggable={false} className="pointer-events-none absolute inset-0 z-2 h-auto w-full select-none" />
      {/* eslint-enable @next/next/no-img-element */}
    </div>
  );
}
