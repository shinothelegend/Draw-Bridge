import { Accent } from "@/components/accent";
import type { Metadata } from "next";
import { Attribution } from "@/components/attribution";
import { Address, Section } from "@/components/ui";
import { deployment } from "@/lib/server/data";

export const metadata: Metadata = { title: "About" };
export const dynamic = "force-dynamic";

const FLOW = [
  ["CoinGecko API", "pools, reserves, holders, prices", "off chain"],
  ["Attestor service", "computes depth, keeps the inputs, signs", "off chain"],
  ["drawbridge_registry", "who may sign, their stake, slashing", "program"],
  ["drawbridge_oracle", "checks the signatures, stores the snapshot", "program"],
  ["drawbridge_vault", "caps, states, trades, deleverage, timelock", "program"],
  ["drawbridge_exit_queue", "epochs, Exit-NAV, pro rata claims", "program"],
  ["Keeper service", "calls the permissionless instructions", "off chain"],
] as const;

export default function AboutPage() {
  const d = deployment();
  const repo = process.env.NEXT_PUBLIC_REPO_URL;
  return (
    <div>
      <h1 className="text-3xl">
        About <Accent>Drawbridge</Accent>
      </h1>
      <p className="mt-2 text-ink-2">Built for the Long Tail hackathon, trading and financial markets track.</p>

      <div className="grid gap-x-10 *:min-w-0 lg:grid-cols-2">
      <div>
      <Section title="The path of a number">
        <ol className="plate px-5 pt-5 pb-1">
          {FLOW.map(([name, does, where], i) => (
            <li key={name} className="rise flex gap-4" style={{ "--i": i } as React.CSSProperties}>
              <span className="flex flex-col items-center" aria-hidden="true">
                <span className={where === "program" ? "mt-2 size-3 rounded-full bg-coral" : "mt-2 size-3 rounded-full border-2 border-ink-3"} />
                {i < FLOW.length - 1 && <span className="w-px flex-1 bg-rule-strong" />}
              </span>
              <span className="pb-4">
                <span className="num block">{name}</span>
                <span className="block text-sm text-ink-2">
                  {does} ({where})
                </span>
              </span>
            </li>
          ))}
        </ol>
      </Section>

      </div>
      <div>
      <Section title={`Program addresses, ${d.cluster}`}>
        <div className="plate p-5">
        {!d.deployed && <p className="mb-3 text-ink-2">These are the declared addresses. Nothing is deployed to {d.cluster} yet.</p>}
        <dl>
          {d.programs.map((p) => (
            <div key={p.address} className="flex justify-between gap-4 border-b border-rule py-2">
              <dt>{p.name === "cpmm" ? "devnet test pool" : p.name}</dt>
              <dd>
                <Address value={p.address} cluster={d.cluster} />
              </dd>
            </div>
          ))}
        </dl>
        </div>
      </Section>

      <Section title="Data">
        <div className="plate p-5">
        <Attribution />
        <p className="text-sm text-ink-3">
          Powered by CoinGecko API. Raw responses are kept for at most 24 hours; snapshots keep derived values and a hash of the inputs.
        </p>
        {repo && (
          <p className="mt-3">
            <a className="link" href={repo} target="_blank" rel="noreferrer">
              Source code
            </a>
          </p>
        )}
        </div>
      </Section>
      </div>
      </div>
    </div>
  );
}
