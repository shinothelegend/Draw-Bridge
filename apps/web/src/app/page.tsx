import { impactBps } from "@drawbridge/core";
import Link from "next/link";
import { ActivityList } from "@/components/activity";
import { Bridge } from "@/components/bridge";
import { Section, StaffGauge } from "@/components/ui";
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
      <h1 className="max-w-3xl text-4xl md:text-5xl">A vault is worth what it can sell</h1>
      <p className="mt-4 max-w-2xl text-lg text-bone-2">
        Solana vaults for long-tail tokens. Position limits follow the liquidity that is really there, and programs enforce them.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link className="btn btn-primary" href={vault ? `/vaults/${vault.address}` : "/vaults"}>
          Open the vault
        </Link>
        <Link className="btn" href="/depth">
          Check a number
        </Link>
      </div>

      <figure className="mt-10">
        <Bridge status={live.status} fill={live.fill} label={`${live.line} State: ${live.status}.`} />
        <figcaption className="num mt-3 border-t border-rule pt-3 text-base">{live.line}</figcaption>
      </figure>

      {vault && (
        <Section title="The same holdings, priced twice">
          <div className="grid gap-4">
            {(
              [
                ["At the last price", vault.spotNavE6],
                ["If sold now", vault.exitNavE6],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="grid items-center gap-x-4 sm:grid-cols-[10rem_1fr_9rem]">
                <span className="text-bone-2">{label}</span>
                <StaffGauge value={Number(value)} max={Number(vault.spotNavE6)} label={`${label}: ${usd(value)}`} />
                <span className="num sm:text-right">{usd(value)}</span>
              </div>
            ))}
          </div>
        </Section>
      )}

      <Section title="From pool to program">
        <ol className="grid gap-px border-y border-rule md:grid-cols-4">
          {STAGES.map(([name, line], i) => (
            <li key={name} className="rise py-4 md:pr-6" style={{ "--i": i } as React.CSSProperties}>
              <p className="font-display text-lg">
                <span className="num mr-2 text-[0.8125rem] text-brass">{i + 1}</span>
                {name}
              </p>
              <p className="mt-1 text-[0.8125rem] text-bone-2">{line}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Latest on chain" aside={<Link className="link" href="/about">Program addresses</Link>}>
        <ActivityList initial={recent} cluster={d.cluster} />
      </Section>
    </>
  );
}
