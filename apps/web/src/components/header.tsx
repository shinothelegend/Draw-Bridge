"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { ago } from "@/lib/format";
import { WalletButton } from "./wallet";

const NAV = [
  ["/depth", "Depth"],
  ["/vaults", "Vaults"],
  ["/attestors", "Attestors"],
  ["/methodology", "Methodology"],
  ["/about", "About"],
] as const;

/** Age of the last attestation run; older than ten minutes is past what vaults accept. */
function Freshness() {
  const [state, setState] = useState<{ at: string; ok: boolean } | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    const load = () =>
      fetch("/api/health", { cache: "no-store" })
        .then((r) => r.json())
        .then((d: { attestor?: { at: string; ok: boolean } | null }) => setState(d.attestor ?? null))
        .catch(() => setState(null))
        .finally(() => setNow(Date.now()));
    void load();
    const id = setInterval(load, 15_000);
    return () => clearInterval(id);
  }, []);
  const stale = !state || !state.ok || now - Date.parse(state.at) > 600_000;
  return (
    <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-semibold text-ink sm:gap-2 sm:text-sm">
      <span className={clsx("size-2.5 rounded-full", stale ? "bg-sealed" : "bg-open")} aria-hidden="true" />
      {state ? `Attested ${ago(state.at, now)}` : "No attestation yet"}
    </span>
  );
}

export function Header({ cluster }: { cluster: string }) {
  const path = usePathname();
  const [nav, setNav] = useState<{ path: string; picked: string | null }>({ path, picked: null });
  const plate = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);

  if (nav.path !== path) setNav({ path, picked: null });
  // The highlight leaves for the clicked page at once, without waiting for it to load.
  const target = nav.picked ?? NAV.find(([href]) => path.startsWith(href))?.[0] ?? "/";

  useLayoutEffect(() => {
    const box = plate.current!;
    const mark = pill.current!;
    const place = () => {
      const link = box.querySelector<HTMLElement>(`a[href="${target}"]`);
      if (!link) return;
      const a = link.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      mark.style.width = `${a.width}px`;
      mark.style.transform = `translate(${a.left - b.left}px, ${a.top - b.top + a.height / 2 - b.height / 2}px)`;
      // At home it waits, unseen, behind the name, so that it has somewhere to slide from.
      mark.style.opacity = target === "/" ? "0" : "1";
    };
    place();
    // No sliding on the first placement, only between pages.
    const ready = requestAnimationFrame(() => (mark.dataset.ready = "true"));
    const resized = new ResizeObserver(place);
    resized.observe(box);
    void document.fonts.ready.then(place);
    return () => {
      cancelAnimationFrame(ready);
      resized.disconnect();
    };
  }, [target]);

  const pick = (href: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    const box = e.currentTarget.getBoundingClientRect();
    // The next page opens out of the button that was pressed.
    document.documentElement.style.setProperty("--origin-x", `${box.left + box.width / 2}px`);
    setNav({ path, picked: href });
  };

  return (
    <header className="page pt-3 xl:sticky xl:top-3 xl:z-30">
      <div ref={plate} className="plate liquid flex flex-wrap items-center gap-x-6 gap-y-1 px-3 py-2 sm:px-4 xl:rounded-full xl:px-6">
        <span ref={pill} className="nav-pill" aria-hidden="true" style={{ opacity: 0 }} />
        <Link
          href="/"
          onClick={pick("/")}
          className="relative order-1 inline-flex min-h-11 items-center font-display text-xl font-extrabold tracking-tight"
        >
          Draw
          <span className="font-script text-[1.2em] text-coral underline decoration-2 underline-offset-4">bridge</span>
        </Link>
        <nav aria-label="Main" className="order-4 -mx-1 flex basis-full xl:order-2 xl:basis-auto">
          {NAV.map(([href, label]) => {
            const on = target === href;
            return (
              <Link
                key={href}
                href={href}
                onClick={pick(href)}
                aria-current={path.startsWith(href) ? "page" : undefined}
                className="relative inline-grid min-h-11 place-items-center px-[5px] text-[0.875rem] font-semibold whitespace-nowrap text-ink-2 hover:text-ink sm:px-2.5 sm:text-base xl:px-3"
              >
                {/* Both faces are always laid out, so choosing a page never shifts the row. */}
                <span className={clsx("col-start-1 row-start-1 transition-opacity duration-200", on && "opacity-0")}>{label}</span>
                <span
                  aria-hidden="true"
                  className={clsx(
                    "col-start-1 row-start-1 font-script text-[1.3em] leading-none font-bold text-coral-deep underline decoration-2 underline-offset-4 transition-opacity duration-200",
                    !on && "opacity-0",
                  )}
                >
                  {label}
                </span>
              </Link>
            );
          })}
        </nav>
        <div className="order-3 flex basis-full flex-wrap items-center gap-2 sm:gap-3 xl:ml-auto xl:basis-auto">
          <Freshness />
          <span className="rounded-full border border-rule-strong bg-white/70 px-2.5 py-1 text-[0.8125rem] font-semibold text-ink-2 sm:px-3 sm:text-sm">
            {cluster}
          </span>
        </div>
        <div className="order-2 ml-auto xl:order-4 xl:ml-0">
          <WalletButton />
        </div>
      </div>
    </header>
  );
}
