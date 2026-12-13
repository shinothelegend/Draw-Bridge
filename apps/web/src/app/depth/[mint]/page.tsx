import { computeSnapshot, type DepthConfig, type Evidence } from "@drawbridge/core";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import depthConfig from "@config/depth.json";
import { StepChart } from "@/components/step-chart";
import { Address, Nameplate, Section } from "@/components/ui";
import { Verify } from "@/components/verify";
import { ago, pct, price, short, usd } from "@/lib/format";
import { deployment, tokenDetail } from "@/lib/server/data";

export const metadata: Metadata = { title: "Token depth" };
export const dynamic = "force-dynamic";

const EXCLUSIONS: Record<string, string> = {
  "quote-not-allowed": "pair not counted",
  "below-minimum": "under $1,000",
};

export default async function TokenPage({ params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  const token = await tokenDetail(mint);
  if (!token) notFound();
  const d = deployment();
  const inputs = token.evidence ? (JSON.parse(token.evidence.body) as Evidence) : null;
  const numbers = inputs ? computeSnapshot(inputs, depthConfig as DepthConfig) : null;
  const holders = inputs?.holders.filter((h) => !h.isPool).slice(0, 10) ?? [];

  return (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-3xl">
          {token.symbol} <span className="font-sans text-base text-ink-3">{token.name}</span>
        </h1>
        <p className="num text-sm text-ink-3">
          <Address value={token.mint} cluster="mainnet-beta" /> on mainnet
          {token.mapped && (
            <>
              , mirrored by devnet test mint <Address value={token.onchainMint} cluster={d.cluster} />
            </>
          )}
        </p>
      </div>

      <div className="mt-6">
        <Nameplate
          readings={[
            { label: "Exit depth", value: usd(token.depthE6), note: `within ${pct(token.impactBps)} price move` },
            { label: "Price", value: price(token.priceE12) },
            { label: "Top 10 holders", value: pct(token.concTop10Bps), note: "pool vaults excluded" },
            { label: "Daily volatility", value: pct(token.volBps) },
            { label: "Read", value: ago(token.computedAt), note: `${token.poolsCounted} pools counted` },
          ]}
        />
      </div>

      <Section title="Verify this number">
        <Verify
          oracleConfig={d.oracleConfig}
          onchainMint={token.onchainMint}
          record={{
            evidenceHash: token.evidenceHash,
            depthE6: token.depthE6,
            priceE12: token.priceE12,
            concTop10Bps: token.concTop10Bps,
          }}
        />
        {token.chain ? (
          <p className="plate num mt-3 p-4 text-sm text-ink-3">
            On chain: <Address value={token.chain.address} cluster={d.cluster} />, {token.chain.signers} signatures,{" "}
            {usd(token.chain.depthE6)} acted on now
            {token.signature && (
              <>
                , last transaction <Address value={token.signature} cluster={d.cluster} kind="tx" />
              </>
            )}
          </p>
        ) : (
          <p className="plate mt-3 p-4 text-sm text-ink-3">No snapshot account on {d.cluster} for this token.</p>
        )}
      </Section>

      <Section title="Depth over time">
        <StepChart
          label="Exit depth"
          format="usd"
          points={token.history.map((h) => ({ t: Date.parse(h.at), v: Number(h.depthE6) / 1e6 }))}
        />
      </Section>

      <Section title="Pools behind the number" aside={inputs ? `inputs read ${ago(inputs.fetchedAt)}` : undefined}>
        {numbers && inputs ? (
          <div className="scroll-x">
            <table className="table text-sm">
              <thead>
                <tr>
                  <th scope="col">Pool</th>
                  <th scope="col">Venue</th>
                  <th scope="col" className="r">
                    Counter side
                  </th>
                  <th scope="col" className="r">
                    Age factor
                  </th>
                  <th scope="col" className="r">
                    Venue factor
                  </th>
                  <th scope="col" className="r">
                    Depth
                  </th>
                </tr>
              </thead>
              <tbody>
                {numbers.pools.map((p) => (
                  <tr key={p.address} className={p.excluded ? "text-ink-3" : undefined}>
                    <td>
                      <a
                        className="num link"
                        href={`https://www.geckoterminal.com/solana/pools/${p.address}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {short(p.address)}
                      </a>
                    </td>
                    <td>{p.dex}</td>
                    <td className="num r">{usd(p.quoteE6)}</td>
                    <td className="num r">{pct(Number(p.ageHaircutBps), 0)}</td>
                    <td className="num r">{pct(Number(p.typeHaircutBps), 0)}</td>
                    <td className="num r">{p.excluded ? EXCLUSIONS[p.excluded] : usd(p.depthE6)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={5}>Holder concentration factor</td>
                  <td className="num r">{pct(numbers.concHaircutBps)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <p className="plate p-4 text-ink-2">Inputs are kept for 24 hours; the latest have expired.</p>
        )}
      </Section>

      <div className="grid gap-x-8 lg:grid-cols-2">
        <Section title="Largest holders">
          {holders.length ? (
            <div className="scroll-x">
            <table className="table text-sm">
              <thead>
                <tr>
                  <th scope="col">Rank</th>
                  <th scope="col" className="r">
                    Share of supply
                  </th>
                </tr>
              </thead>
              <tbody>
                {holders.map((h, i) => (
                  <tr key={i}>
                    <td className="num">{i + 1}</td>
                    <td className="num r">{Number(h.percentage).toFixed(2)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          ) : (
            <p className="plate p-4 text-ink-2">No holder list in the current inputs.</p>
          )}
        </Section>
        <Section title="Holder count, 30 days">
          {token.holdersChart ? (
            <StepChart
              label="Holders"
              format="count"
              points={token.holdersChart.points.map(([t, v]) => ({ t, v }))}
            />
          ) : (
            <p className="plate p-4 text-ink-2">No holder history for this token.</p>
          )}
        </Section>
      </div>
    </>
  );
}
