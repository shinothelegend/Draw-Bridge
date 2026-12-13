import { Accent } from "@/components/accent";
import { readJson } from "@drawbridge/runtime";
import type { Metadata } from "next";
import depth from "@config/depth.json";
import discovery from "@config/discovery.json";
import { Section } from "@/components/ui";
import { pct } from "@/lib/format";

export const metadata: Metadata = { title: "Methodology" };
export const dynamic = "force-dynamic";

const Formula = ({ children }: { children: string }) => (
  <pre className="num scroll-x rounded-sm bg-white/70 p-4 text-sm leading-relaxed">{children}</pre>
);

function vectorCount(): number | null {
  try {
    const file = readJson<Record<string, unknown>>("tests/golden/vectors.json");
    return Object.values(file).reduce<number>((n, v) => n + (Array.isArray(v) ? v.length : 0), 0);
  } catch {
    return null;
  }
}

export default function MethodologyPage() {
  const vectors = vectorCount();
  const i = depth.impactBps;
  return (
    <div>
      <h1 className="text-3xl">
        How it is <Accent>measured</Accent>
      </h1>
      <p className="mt-2 text-ink-2">
        Every constant on this page is read from the file the attestors use. They are assumptions, not fitted results.
      </p>

      <div className="grid gap-x-10 *:min-w-0 lg:grid-cols-2">
      <div>
      <Section title="Depth of one pool">
        <div className="plate p-5">
        <Formula>{`depth = R × i / (1 − i)

R  value of the other asset in the pool,
   never more than half of total reserves
i  price impact tolerated: ${pct(i, 0)}`}</Formula>
        <p className="mt-3 text-ink-2">
          This is the constant-product result for how much can be sold before the price has moved by i. Reserves are used, not volume: volume can be manufactured and says nothing about what a sale would meet.
        </p>
        </div>
      </Section>

      <Section title="Same arithmetic in two places">
        <p className="plate p-5 text-ink-2">
          The browser and the attestors run the TypeScript engine; the programs run Rust.
          {vectors !== null && (
            <>
              {" "}
              The test suite checks that they agree exactly on <span className="num">{vectors.toLocaleString("en-US")}</span> generated cases.
            </>
          )}
        </p>
      </Section>
      </div>
      <div>
      <Section title="Depth of a token">
        <div className="plate p-5">
        <Formula>{`exit depth = concentration factor
           × Σ pools ( depth × age factor
                       × venue factor )`}</Formula>
        <div className="scroll-x mt-4">
        <table className="table text-sm [&_td]:break-words [&_td]:whitespace-normal">
          <thead>
            <tr>
              <th scope="col">Constant</th>
              <th scope="col" className="r">
                Value
              </th>
            </tr>
          </thead>
          <tbody>
            {depth.ageHaircut.map((t) => (
              <tr key={String(t.maxAgeHours)}>
                <td>{t.maxAgeHours === null ? "Age factor, older pools" : `Age factor, pool younger than ${t.maxAgeHours} h`}</td>
                <td className="num r">{pct(t.bps, 0)}</td>
              </tr>
            ))}
            <tr>
              <td>Venue factor for concentrated-liquidity venues ({depth.concentratedDexIds.join(", ")})</td>
              <td className="num r">{pct(depth.concentratedHaircutBps, 0)}</td>
            </tr>
            <tr>
              <td>
                Concentration factor: full up to {pct(depth.concentrationHaircut.freeTop10Bps, 0)} held by the top ten, falling to its floor at{" "}
                {pct(depth.concentrationHaircut.maxTop10Bps, 0)}
              </td>
              <td className="num r">{pct(depth.concentrationHaircut.floorBps, 0)}</td>
            </tr>
            <tr>
              <td>Pairs counted: against USDC, USDT or SOL, with at least this much on the other side</td>
              <td className="num r">${depth.minPoolQuoteUsd.toLocaleString("en-US")}</td>
            </tr>
            <tr>
              <td>Pools read per token</td>
              <td className="num r">{depth.maxPools}</td>
            </tr>
          </tbody>
        </table>
        </div>
        </div>
      </Section>

      </div>
      </div>

      <Section title="Which tokens are read">
        <p className="plate p-5 text-ink-2">
          CoinGecko’s pool filter picks the busiest Solana tokens with a pool holding ${discovery.reserveMinUsd.toLocaleString("en-US")} to $
          {discovery.reserveMaxUsd.toLocaleString("en-US")}, trading at least ${discovery.volumeMinUsd.toLocaleString("en-US")} a day, older than{" "}
          {discovery.ageMinHours} hours and valued at no more than ${discovery.fdvMaxUsd.toLocaleString("en-US")}. Bridged bitcoin, ether, ZEC and HYPE are left out by hand: they are
          not long-tail tokens.
        </p>
      </Section>

      <Section title="What the vault does with it">
        <div className="plate grid items-center gap-x-10 gap-y-3 p-5 *:min-w-0 lg:grid-cols-[auto_minmax(16rem,1fr)]">
        <Formula>{`cap           = min( max NAV share × NAV , k × exit depth )
value at exit = spot × H / (H + spot),   H = depth × (1 − i) / i
Exit-NAV      = USDC + Σ value at exit
shares minted = deposit ÷ spot NAV per share
epoch payout  = requested shares × Exit-NAV ÷ supply,
                limited to USDC above the floor`}</Formula>
        <p className="text-ink-2">
          A lower depth applies at once. A higher one ramps in, so adding liquidity for a few minutes does not raise a cap. A snapshot past the vault’s age limit counts as no depth: the vault stops buying and settling, and may only reduce.
        </p>
        </div>
      </Section>

      <div className="grid gap-x-10 *:min-w-0 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Section title="Threats" id="threats">
        <div className="scroll-x mt-4">
        <table className="table text-sm [&_td]:whitespace-normal">
          <thead>
            <tr>
              <th scope="col">Attempt</th>
              <th scope="col">Answer</th>
            </tr>
          </thead>
          <tbody>
            {[
              ["Add liquidity briefly to raise a cap", "Increases ramp in; decreases are immediate."],
              ["Replay an old snapshot", "Epochs must strictly increase and measurements expire."],
              ["Sign two values for one measurement", "Anyone can submit both signatures and slash the stake."],
              ["Manager trades through their own program", "The swap program is fixed and balances are re-read after every swap."],
              ["Donate to move the share price", "Accounting is internal; unsolicited transfers are ignored."],
              ["Loosen limits and act before depositors react", "Loosening waits for the timelock; tightening is instant."],
              ["Force a sale on stale data", "Permissionless deleverage requires a fresh snapshot."],
            ].map(([attempt, answer]) => (
              <tr key={attempt}>
                <td>{attempt}</td>
                <td className="text-ink-2">{answer}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </Section>

      <Section title="Limits" id="limits">
        <div className="scroll-x mt-4">
        <table className="table text-sm [&_td]:whitespace-normal">
          <thead>
            <tr>
              <th scope="col">What to keep in mind</th>
            </tr>
          </thead>
          <tbody>
            {[
              "Depth is an estimate. It does not guarantee that a sale fills at that price.",
              "Concentrated-liquidity pools are approximated by a flat factor, not by reading their ticks.",
              "The team runs every attestor. A dishonest operator could sign false numbers; the evidence would show it for 24 hours.",
              "Reserve history is not available, so past depth exists only from when the attestors began recording it.",
              "On devnet, vaults trade test tokens in test pools that a keeper holds at the attested price.",
              "The programs have not been audited.",
            ].map((limit) => (
              <tr key={limit}>
                <td className="text-ink-2">{limit}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </Section>
      </div>
    </div>
  );
}
