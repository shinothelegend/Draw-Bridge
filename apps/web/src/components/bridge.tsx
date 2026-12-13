"use client";

import { useEffect, useState } from "react";
import type { TokenStatus } from "@/lib/types";

/** Angles that have a rendered frame, from down (buys cross) to fully raised. */
const ANGLES = [0, 9, 18, 27, 36, 45, 54, 62];
const TARGET: Record<TokenStatus, number> = { Open: 0, Capped: 9, Raised: 36, Sealed: 62 };
const frame = (angle: number) => `/art/bridge-${angle}.webp`;

/**
 * The drawbridge diorama. The leaves stand at the angle of a real state: the page arrives with the
 * bridge raised and lowers it to whatever the data calls for.
 */
export function Bridge({ status, label }: { status: TokenStatus; label: string }) {
  const [angle, setAngle] = useState(62);
  const target = TARGET[status];

  useEffect(() => {
    let timer = 0;
    let cancelled = false;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const load = (a: number) =>
      new Promise<void>((done) => {
        const img = new Image();
        img.onload = img.onerror = () => done();
        img.src = frame(a);
      });
    void (async () => {
      // Every frame between here and there is fetched before the leaves move.
      const from = ANGLES.indexOf(angle);
      const to = ANGLES.indexOf(target);
      const step = to > from ? 1 : -1;
      const path = still ? [target] : Array.from({ length: Math.abs(to - from) }, (_, i) => ANGLES[from + step * (i + 1)]!);
      await Promise.all(path.map(load));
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

  return (
    <div className="bob">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={frame(angle)}
        alt={label}
        width={1200}
        height={640}
        fetchPriority="high"
        draggable={false}
        className="block h-auto w-full drop-shadow-[0_28px_24px_rgb(15_70_120_/_0.22)] select-none"
      />
    </div>
  );
}
