"use client";

import { useEffect, useRef, useState } from "react";
import { place, stateAt } from "./crossing";

/** Angles that have a rendered frame, from fully raised to closed. */
const CLOSING = [62, 54, 45, 36, 27, 18, 9, 0];
const frame = (angle: number) => `/art/bridge-${angle}.webp`;
const RAILS = "/art/bridge-front-0.webp";
const PIPS = [0, 1, 2];

/**
 * The drawbridge diorama. It arrives raised, closes, and then Pips walk across it in an endless
 * line. It is a picture, not a reading: the live state is written under it.
 */
export function Bridge({ label }: { label: string }) {
  const [angle, setAngle] = useState(62);
  const walkers = useRef<(HTMLDivElement | null)[]>([]);
  const closed = angle === 0;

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
    const path = still ? [0] : CLOSING.slice(1);
    // Every frame is fetched before the leaves move, so none of them flashes.
    void Promise.all([...path.map(frame), RAILS, "/art/pip-walk.webp"].map(load)).then(() => {
      const next = (i: number) => {
        if (cancelled || i >= path.length) return;
        setAngle(path[i]!);
        timer = window.setTimeout(() => next(i + 1), 90);
      };
      next(0);
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  // Nobody steps onto the bridge until it is closed.
  useEffect(() => {
    if (!closed) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      place(walkers.current[0], { x: -2.3, frame: 0, opacity: 1 });
      return;
    }
    let raf = 0;
    const began = performance.now();
    const tick = (now: number) => {
      const seconds = (now - began) / 1000;
      const arriving = Math.min(1, seconds / 0.4);
      for (const i of PIPS) {
        const w = stateAt(seconds, i / PIPS.length + 0.12);
        place(walkers.current[i], { ...w, opacity: w.opacity * arriving });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [closed]);

  return (
    <div className="bob relative">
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
      {closed && (
        <img src={RAILS} alt="" width={1200} height={640} draggable={false} className="pointer-events-none absolute inset-0 h-auto w-full select-none" />
      )}
      {/* eslint-enable @next/next/no-img-element */}
    </div>
  );
}
