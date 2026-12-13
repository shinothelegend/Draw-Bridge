"use client";

import { clsx } from "clsx";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

/** Frames in public/art/pip.webp: rows 0-2 are head turns (up, level, down), row 3 is actions. */
const COLS = 7;
const AHEAD = 10;
const BLINK = 21;
const WAVE = [22, 23];
const TALK = 24;
const POINT = 25;
const WORRIED = 26;

const TIPS: [RegExp, string[]][] = [
  [/^\/$/, [
    "I keep the gate. A vault is only worth what it can sell.",
    "The tag under the bridge is the live state of the vault.",
    "Every number here comes from a stored reading or an account on chain.",
  ]],
  [/^\/depth\/.+/, [
    "Press Verify and your browser redoes the sum itself.",
    "Young pools and crowded holders count for less.",
  ]],
  [/^\/depth/, [
    "Depth is how much can be sold before the price moves 2%.",
    "Reserves count. Volume does not, because volume can be manufactured.",
  ]],
  [/\/exit$/, [
    "Redemptions fill together at the epoch cutoff.",
    "If cash is short, everyone is filled by the same share.",
  ]],
  [/^\/vaults\/.+/, [
    "The mark on each gauge is the cap. The program will not buy past it.",
    "NAV at exit is what a redemption is priced at.",
  ]],
  [/^\/vaults/, ["Caps follow depth. Thin liquidity means a smaller position."]],
  [/^\/attestors/, [
    "Two keys must agree on every reading.",
    "The team runs all of them for now. That is a limit worth knowing.",
  ]],
  [/^\/methodology/, ["The constants on this page are the ones the attestors use."]],
  [/./, ["Follow one number from a pool to a program."]],
];

const subscribe = (notify: () => void) => {
  window.addEventListener("pip", notify);
  return () => window.removeEventListener("pip", notify);
};
const read = () => (localStorage.getItem("pip") === "hidden" ? "hidden" : "shown");
const write = (value: "hidden" | "shown") => {
  localStorage.setItem("pip", value);
  window.dispatchEvent(new Event("pip"));
};

/** The guide: turns to watch the pointer, blinks, waves and says what each screen is for. */
export function Pip() {
  const path = usePathname();
  const state = useSyncExternalStore(subscribe, read, () => "server");
  const tips = TIPS.find(([route]) => route.test(path))![1];
  const [at, setAt] = useState({ path, tip: 0 });
  const [open, setOpen] = useState(false);
  const closing = useRef(0);
  const [look, setLook] = useState(AHEAD);
  const [act, setAct] = useState<number | null>(null);
  const body = useRef<HTMLButtonElement>(null);
  const timers = useRef<number[]>([]);

  // A new page starts from its first tip.
  if (at.path !== path) setAt({ path, tip: 0 });

  /** The bubble leaves by itself so it never sits on the page for long. */
  const closeLater = () => {
    clearTimeout(closing.current);
    closing.current = window.setTimeout(() => setOpen(false), 9000);
  };

  useEffect(() => {
    // Below desktop widths it would cover the page, so there it waits to be asked.
    if (state !== "shown" || !matchMedia("(min-width: 1024px)").matches) return;
    const opening = window.setTimeout(() => {
      setOpen(true);
      closeLater();
    }, 600);
    return () => {
      clearTimeout(opening);
      clearTimeout(closing.current);
    };
  }, [path, state]);

  const play = (frames: number[], each: number) => {
    timers.current.forEach(clearTimeout);
    timers.current = frames.map((f, i) => window.setTimeout(() => setAct(f), i * each));
    timers.current.push(window.setTimeout(() => setAct(null), frames.length * each));
  };

  useEffect(() => {
    if (state !== "shown" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let blink = 0;
    const schedule = () => {
      blink = window.setTimeout(() => {
        setAct((a) => a ?? BLINK);
        window.setTimeout(() => setAct((a) => (a === BLINK ? null : a)), 140);
        schedule();
      }, 2600 + Math.random() * 3200);
    };
    schedule();
    const follow = (e: PointerEvent) => {
      const box = body.current?.getBoundingClientRect();
      if (!box) return;
      const col = Math.round(Math.max(-1, Math.min(1, (e.clientX - box.left - box.width / 2) / 420)) * 3) + 3;
      const dy = e.clientY - box.top - box.height / 3;
      const row = dy < -180 ? 0 : dy > 110 ? 2 : 1;
      setLook(row * COLS + col);
    };
    window.addEventListener("pointermove", follow, { passive: true });
    return () => {
      clearTimeout(blink);
      window.removeEventListener("pointermove", follow);
    };
  }, [state]);

  // On arrival at a page: point at it and talk, or look worried if a bridge there is raised.
  useEffect(() => {
    if (state !== "shown" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const worried = !!document.querySelector("[data-mood='worried']");
    play([POINT, POINT, TALK, POINT, TALK, POINT, ...(worried ? [WORRIED, WORRIED, WORRIED, WORRIED] : [])], 260);
    return () => timers.current.forEach(clearTimeout);
  }, [path, state]);

  if (state === "server") return null;
  if (state === "hidden") {
    return (
      <button type="button" className="btn fixed right-3 bottom-[calc(var(--foot)+0.5rem)] z-40 text-sm" onClick={() => write("shown")}>
        Ask Pip
      </button>
    );
  }

  const frame = act ?? look;
  // Inner pages run their cards to the edge, so he stands smaller there.
  const small = path !== "/";
  const tip = tips[at.tip % tips.length]!;
  return (
    <aside aria-label="Guide" className="pointer-events-none fixed right-2 bottom-[calc(var(--foot)+0.25rem)] z-40 flex items-end justify-end gap-1">
      {open && (
        <div
          key={tip}
          onPointerEnter={() => clearTimeout(closing.current)}
          onPointerLeave={closeLater}
          onFocus={() => clearTimeout(closing.current)}
          className={clsx("plate pop pointer-events-auto mb-10 w-60 p-4 text-sm max-sm:w-52 max-sm:p-3", !small && "sm:mb-16")}
        >
          <p aria-live="polite">{tip}</p>
          <div className="mt-2 flex gap-4">
            {tips.length > 1 && (
              <button
                type="button"
                className="link min-h-9 cursor-pointer"
                onClick={() => {
                  setAt({ ...at, tip: at.tip + 1 });
                  play([TALK, AHEAD, TALK, AHEAD], 170);
                }}
              >
                Next
              </button>
            )}
            <button type="button" className="link min-h-9 cursor-pointer" onClick={() => write("hidden")}>
              Hide
            </button>
          </div>
        </div>
      )}
      <button
        ref={body}
        type="button"
        aria-label={open ? "Pip, close the tip" : "Pip, show a tip"}
        aria-expanded={open}
        className={clsx("pip-sprite bob pointer-events-auto size-16 shrink-0 cursor-pointer", small ? "sm:size-20" : "sm:size-28 lg:size-36")}
        style={{ backgroundPosition: `${((frame % COLS) / (COLS - 1)) * 100}% ${(Math.floor(frame / COLS) / 3) * 100}%` }}
        onClick={() => {
          setOpen(!open);
          if (!open) closeLater();
          play([...WAVE, ...WAVE, ...WAVE], 130);
        }}
      />
    </aside>
  );
}
