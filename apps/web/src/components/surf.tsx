"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** How long the wave takes to cover the screen, and to leave it. See .surf in globals.css. */
const IN = 460;
const OUT = 640;
/** A page that never arrives must not leave the screen under water. */
const LIMIT = 6000;

// Wavy on both sides; wide enough to cover the screen while it is centred.
const WATER = "M100 0H1300q90 125 0 250t0 250t0 250t0 250H100q-90-125 0-250t0-250t0-250t0-250Z";
const RIPPLES = [180, 470, 760].map((y, i) => `M${220 + i * 60} ${y}q60-24 120 0${"t120 0".repeat(6)}`);

interface Ride {
  /** Where the click asked to go; null when the browser already moved (back and forward). */
  href: string | null;
  path: string;
}

/** Pip surfs a wave across the screen between pages; the next page loads under it. */
export function Surf() {
  const path = usePathname();
  const router = useRouter();
  const [ride, setRide] = useState<Ride | null>(null);
  // Covering until the wanted page is there, then leaving.
  const phase = ride && !ride.href && ride.path === path ? "out" : "in";

  useEffect(() => {
    const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element).closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
      const url = new URL(link.href);
      if (url.origin !== location.origin || url.pathname === location.pathname || url.pathname.startsWith("/api/") || still()) return;
      // Holds Next's own navigation back until the water has covered the screen.
      e.preventDefault();
      setRide({ href: url.pathname + url.search + url.hash, path: url.pathname });
    };
    const travel = () => {
      if (!still()) setRide({ href: null, path: location.pathname });
    };
    window.addEventListener("click", click, true);
    window.addEventListener("popstate", travel);
    return () => {
      window.removeEventListener("click", click, true);
      window.removeEventListener("popstate", travel);
    };
  }, []);

  useEffect(() => {
    if (!ride?.href) return;
    const href = ride.href;
    const timer = window.setTimeout(() => {
      router.push(href);
      setRide({ href: null, path: ride.path });
    }, IN);
    return () => clearTimeout(timer);
  }, [ride, router]);

  useEffect(() => {
    if (!ride) return;
    const timer = window.setTimeout(() => setRide(null), phase === "out" ? OUT : LIMIT);
    return () => clearTimeout(timer);
  }, [ride, phase]);

  if (!ride) return null;
  return (
    <div className="surf" data-phase={phase} aria-hidden="true">
      <svg className="surf-water surf-behind" viewBox="0 0 1400 1000" preserveAspectRatio="none">
        <path d={WATER} fill="#b4e6ee" />
      </svg>
      <svg className="surf-water" viewBox="0 0 1400 1000" preserveAspectRatio="none">
        <defs>
          <linearGradient id="surf-sea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#90d8e6" />
            <stop offset="1" stopColor="#3aa9c4" />
          </linearGradient>
        </defs>
        <path d={WATER} fill="url(#surf-sea)" stroke="#fff" strokeWidth="6" vectorEffect="non-scaling-stroke" />
        {RIPPLES.map((d) => (
          <path key={d} d={d} fill="none" stroke="rgb(255 255 255 / 0.65)" strokeWidth="4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      <div className="surf-rider">
        <div className="surf-balance">
          <div className="surf-pip" />
          <svg className="surf-crest" viewBox="0 0 400 100">
            <path d="M0 100C60 100 80 30 170 30S300 46 400 100Z" fill="#2f9cb9" />
            <path d="M14 96C62 92 90 30 170 30S292 44 388 95" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" />
            <g fill="#fff">
              <circle cx="62" cy="42" r="9" />
              <circle cx="34" cy="62" r="6" />
              <circle cx="92" cy="18" r="5" />
              <circle cx="330" cy="38" r="5" />
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
}
