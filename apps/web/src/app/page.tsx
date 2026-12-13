import { impactBps } from "@drawbridge/core";
import Link from "next/link";
import { ActivityList } from "@/components/activity";
import { Accent } from "@/components/accent";
import { Bridge } from "@/components/bridge";
import { Section, StaffGauge, StateTag } from "@/components/ui";
import { pct, usd } from "@/lib/format";
import { activity, deployment, vaultList, watchlist } from "@/lib/server/data";
import type { TokenStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

/** The most telling live reading available, or an honest absence. */
async function reading() {
  const [{ vaults }, { rows }] = await Promise.all([
    vaultList().catch(() => ({ vaults: [] })),
    watchlist(),
  ]);
  const vault = vaults[0];
  const position = vault?.positions.reduce<(typeof vault.positions)[number] | null>(
    (best, p) => (BigInt(p.spotE6) > BigInt(best?.spotE6 ?? "0") ? p : best),
    null,
  );
  if (vault && position) {
    const move = impactBps(BigInt(position.spotE6), BigInt(position.depthE6), BigInt(position.impactBps));
    return {
      vault,
      status: position.status as TokenStatus,
      fill: Number(position.capE6) ? Number(position.spotE6) / Number(position.capE6) : null,
      line:
        position.depthE6 === "0"
          ? `${vault.name} holds ${usd(position.spotE6)} of ${position.symbol}. No current depth, so it is sealed.`
          : `${vault.name} holds ${usd(position.spotE6)} of ${position.symbol}. Selling all of it now would move the price about ${pct(Number(move))}.`,
    };
  }
  const deepest = rows[0];
  if (deepest) {
    return {
      vault,
      status: "Open" as TokenStatus,
      fill: null,
      line: `${deepest.symbol} can absorb ${usd(deepest.depthE6)} of selling before its price moves about ${pct(deepest.impactBps, 0)}.`,
    };
  }
  return { vault, status: "Sealed" as TokenStatus, fill: null, line: "No measurement yet, so the bridge stays up." };
}

const STAGES = [
  ["Measure", "Pool reserves, holders and prices are read from CoinGecko and reduced to one number: exit depth."],
  ["Attest", "Attestors sign it. The oracle program accepts it only with a quorum of registered keys."],
  ["Enforce", "The vault program caps each position at a multiple of that depth and stops buys when it is exceeded."],
  ["Redeem", "Exits queue by epoch and pay what the holdings would fetch if sold, not their last price."],
] as const;

export default async function Home() {
  const [live, recent] = await Promise.all([reading(), activity(8)]);
  const d = deployment();
  const vault = live.vault;
  return (
    <>
      <div className="grid items-center gap-8 lg:min-h-[calc(100svh-11.5rem)] lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:content-start lg:pt-6">
        <div>
          <h1 className="text-4xl md:text-5xl xl:text-[5rem]">
            A vault is worth what it can <Accent>sell</Accent>
          </h1>
          <p className="mt-5 max-w-xl text-lg text-ink-2 xl:text-xl">
            Solana vaults for long-tail tokens. Position limits follow the liquidity that is really there, and programs enforce them.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link className="btn btn-primary" href={vault ? `/vaults/${vault.address}` : "/vaults"}>
              Open the vault
            </Link>
            <Link className="btn" href="/depth">
              Check a number
            </Link>
          </div>
        </div>

        <figure data-mood={live.status === "Raised" || live.status === "Sealed" ? "worried" : undefined}>
          <Bridge status={live.status} label={`${live.line} State: ${live.status}.`} />
          <figcaption className="plate mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-4">
            <StateTag status={live.status} />
            <span className="text-base font-semibold">{live.line}</span>
          </figcaption>
        </figure>
      </div>

      {vault && (
        <Section
          title={
            <>
              The same holdings, priced <Accent>twice</Accent>
            </>
          }
        >
          <div className="plate grid gap-4 p-5">
            {(
              [
                ["At the last price", vault.spotNavE6],
                ["If sold now", vault.exitNavE6],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="grid items-center gap-x-4 sm:grid-cols-[10rem_1fr_9rem]">
                <span className="text-ink-2">{label}</span>
                <StaffGauge value={Number(value)} max={Number(vault.spotNavE6)} label={`${label}: ${usd(value)}`} />
                <span className="num sm:text-right">{usd(value)}</span>
              </div>
            ))}
          </div>
        </Section>
      )}

      <Section
        title={
          <>
            From pool to <Accent>program</Accent>
          </>
        }
      >
        <ol className="grid gap-4 md:grid-cols-4">
          {STAGES.map(([name, line], i) => (
            <li key={name} className="plate step p-6" style={{ "--i": i } as React.CSSProperties}>
              <p className="font-display text-xl font-bold">
                <span className="step-number num mr-2 inline-grid size-7 place-items-center rounded-full bg-white align-middle text-sm text-coral-deep">
                  {i + 1}
                </span>
                {name}
              </p>
              <p className="mt-2 text-base text-ink-2">{line}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section
        title={
          <>
            Latest on <Accent>chain</Accent>
          </>
        }
        aside={
          <Link className="link text-lg" href="/about">
            Program addresses
          </Link>
        }
      >
        <ActivityList initial={recent} cluster={d.cluster} />
      </Section>
    </>
  );
}
