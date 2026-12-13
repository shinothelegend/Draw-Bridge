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
    <span className="num inline-flex items-center gap-2 text-xs text-bone-2">
      <span className={clsx("size-2", stale ? "bg-sealed" : "bg-open")} aria-hidden="true" />
      {state ? `Attested ${ago(state.at, now)}` : "No attestation yet"}
    </span>
  );
}

export function Header({ cluster }: { cluster: string }) {
  const path = usePathname();
  return (
    <header className="border-b border-rule">
      <div className="page flex flex-wrap items-center gap-x-6 gap-y-1 py-3">
        <Link href="/" className="font-display text-lg">
          Drawbridge
        </Link>
        <nav aria-label="Main" className="order-last -mx-2 flex w-full overflow-x-auto md:order-none md:w-auto">
          {NAV.map(([href, label]) => {
            const active = path.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={clsx(
                  "inline-flex min-h-11 items-center px-2 whitespace-nowrap",
                  active ? "text-bone underline decoration-brass decoration-2 underline-offset-8" : "text-bone-3 hover:text-bone",
                )}
              >
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
          <Freshness />
          <span className="num rounded-sm border border-rule-strong px-2 py-1 text-xs text-bone-2">{cluster}</span>
          <WalletButton />
        </div>
      </div>
    </header>
  );
}
