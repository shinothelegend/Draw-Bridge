"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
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
    <span className="num inline-flex items-center gap-1.5 text-[0.6875rem] text-ink-2 sm:gap-2 sm:text-xs">
      <span className={clsx("size-2", stale ? "bg-sealed" : "bg-open")} aria-hidden="true" />
      {state ? `Attested ${ago(state.at, now)}` : "No attestation yet"}
    </span>
  );
}

export function Header({ cluster }: { cluster: string }) {
  const path = usePathname();
  return (
    <header className="page pt-3 xl:sticky xl:top-3 xl:z-30">
      <div className="plate liquid flex flex-wrap items-center gap-x-6 gap-y-1 px-3 py-2 sm:px-4 xl:rounded-full xl:px-6">
        <Link href="/" className="order-1 inline-flex min-h-11 items-center font-display text-xl font-extrabold tracking-tight">
          Draw
          <span className="font-script text-[1.2em] text-coral underline decoration-2 underline-offset-4">bridge</span>
        </Link>
        <nav aria-label="Main" className="order-4 -mx-1 flex basis-full overflow-x-auto [scrollbar-width:none] xl:order-2 xl:basis-auto">
          {NAV.map(([href, label]) => {
            const active = path.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={clsx(
                  "inline-flex min-h-11 items-center px-[3px] text-[0.875rem] font-semibold whitespace-nowrap sm:px-1.5 sm:text-base xl:px-2",
                  active
                    ? "font-script text-[1.15rem]! font-bold text-coral-deep underline decoration-2 underline-offset-4 sm:text-[1.35rem]!"
                    : "text-ink-2 hover:text-ink",
                )}
              >
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="order-3 flex basis-full flex-wrap items-center gap-2 sm:gap-3 xl:ml-auto xl:basis-auto">
          <Freshness />
          <span className="num rounded-full border border-rule-strong px-2 py-1 text-[0.6875rem] sm:px-3 sm:text-xs text-ink-2">{cluster}</span>
        </div>
        <div className="order-2 ml-auto xl:order-4 xl:ml-0">
          <WalletButton />
        </div>
      </div>
    </header>
  );
}
