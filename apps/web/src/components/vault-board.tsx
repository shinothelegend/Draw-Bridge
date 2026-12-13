"use client";

import { Accent } from "@/components/accent";
import Link from "next/link";
import { pct, price, slotsToText, units, usd } from "@/lib/format";
import type { PolicyView, VaultView } from "@/lib/types";
import { DepositPanel } from "./deposit-panel";
import { Failure } from "./failure";
import { Simulation } from "./simulation";
import { Address, Nameplate, Section, StaffGauge, StateTag } from "./ui";
import { usePoll } from "./use-poll";

const POLICY: [keyof PolicyView, string, (v: PolicyView) => string][] = [
  ["maxNavBpsPerToken", "Most of NAV in one token", (p) => pct(p.maxNavBpsPerToken, 0)],
  ["depthKBps", "Position limit against exit depth", (p) => `${(p.depthKBps / 10_000).toFixed(2)}×`],
  ["maxLongtailBps", "Most of NAV outside USDC", (p) => pct(p.maxLongtailBps, 0)],
  ["minBufferBps", "USDC floor", (p) => pct(p.minBufferBps, 0)],
  ["concVetoBps", "Concentration veto, top 10", (p) => pct(p.concVetoBps, 0)],
  ["maxSlippageBps", "Worst trade price against attested", (p) => pct(p.maxSlippageBps)],
  ["deleverageBountyBps", "Deleverage bounty", (p) => pct(p.deleverageBountyBps, 2)],
  ["maxAgeSlots", "Snapshot age limit", (p) => slotsToText(BigInt(p.maxAgeSlots))],
  ["timelockSlots", "Delay before loosening", (p) => slotsToText(BigInt(p.timelockSlots))],
  ["maxTvlE6", "Deposit ceiling", (p) => usd(p.maxTvlE6)],
];

export function VaultBoard({ initial, cluster }: { initial: VaultView; cluster: string }) {
  const { data: vault, failed, refresh } = usePoll(`/api/vault/${initial.address}`, initial, 10_000);
  const max = Math.max(1, ...vault.positions.flatMap((p) => [Number(p.spotE6), Number(p.capE6)]));
  const haircut = BigInt(vault.spotNavE6) - BigInt(vault.exitNavE6);

  return (
    <div className="grid gap-x-8 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
      <div className="min-w-0 lg:col-start-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-3xl">{vault.name}</h1>
          <p className="text-[0.8125rem] text-ink-3">
            <Address value={vault.address} cluster={cluster} />, managed by <Address value={vault.authority} cluster={cluster} />
          </p>
        </div>

        {failed && (
          <div className="mt-4">
            <Failure line="Refresh failed. Showing the last reading." retry={() => void refresh()} />
          </div>
        )}
        {vault.paused && <p className="plate mt-4 border-raised/60 p-3">Paused. Trades, deposits and settlement are stopped.</p>}
        {!vault.fresh && <p className="plate mt-4 border-capped/60 p-3">A held token has no fresh attestation. The vault is reduce-only.</p>}
        {vault.shortfallE6 !== "0" && (
          <p className="plate mt-4 p-3">
            Redemptions are waiting for <span className="num">{usd(vault.shortfallE6)}</span>. Anyone may sell to raise it.
          </p>
        )}
        {vault.pendingPolicy && (
          <p className="plate mt-4 border-buoy p-3">
            A looser policy is queued, live in{" "}
            <span className="num">{slotsToText(BigInt(vault.pendingPolicy.etaSlot) - BigInt(vault.slot))}</span>. Redeem before then if you disagree.
          </p>
        )}

        <div className="mt-6">
          <Nameplate
            readings={[
              { label: "NAV at spot", value: usd(vault.spotNavE6), note: "what deposits price at" },
              { label: "NAV at exit", value: usd(vault.exitNavE6), note: "what redemptions price at" },
              { label: "Cost of leaving", value: usd(haircut > 0n ? haircut : 0n) },
              { label: "USDC held", value: usd(vault.bufferE6) },
            ]}
          />
        </div>
      </div>

      <aside className="mt-8 flex flex-col gap-4 lg:sticky lg:top-4 xl:top-28 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:self-start">
        <DepositPanel vault={vault} cluster={cluster} onDone={() => void refresh()} />
      </aside>

      <div className="min-w-0 lg:col-start-1">
        <Section title={
            <>
              Positions against <Accent>caps</Accent>
            </>
          } aside="Bar: position. Dark mark: cap.">
          {vault.positions.length ? (
            <ul className="plate px-4 [&>li:last-child]:border-b-0">
              {vault.positions.map((p, i) => (
                <li key={p.mint} className="rise border-b border-rule py-3" style={{ "--i": i } as React.CSSProperties}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">
                      {p.mainnetMint ? (
                        <Link className="link" href={`/depth/${p.mainnetMint}`}>
                          {p.symbol}
                        </Link>
                      ) : (
                        p.symbol
                      )}
                      <span className="num ml-2 text-xs text-ink-3">
                        {units(p.amount, p.decimals)} at {price(p.priceE12)}
                      </span>
                    </span>
                    <StateTag status={p.status} />
                  </div>
                  <div className="mt-2">
                    <StaffGauge
                      value={Number(p.spotE6)}
                      cap={Number(p.capE6)}
                      max={max}
                      status={p.status}
                      label={`${p.symbol} position ${usd(p.spotE6)} against cap ${usd(p.capE6)}`}
                    />
                  </div>
                  <dl className="num mt-1 flex flex-wrap gap-x-5 text-xs text-ink-2">
                    {(
                      [
                        ["Position", p.spotE6],
                        ["Cap", p.capE6],
                        ["At exit", p.exitE6],
                        ["Exit depth", p.depthE6],
                      ] as const
                    ).map(([label, value]) => (
                      <div key={label} className="flex gap-1.5">
                        <dt className="text-ink-3">{label}</dt>
                        <dd>{usd(value)}</dd>
                      </div>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          ) : (
            <p className="plate p-4 text-ink-2">No tokens listed yet.</p>
          )}
        </Section>

        <Section title={
            <>
              Limits the program <Accent>enforces</Accent>
            </>
          }>
          <dl className="plate grid gap-x-8 px-4 py-1 sm:grid-cols-2">
            {POLICY.map(([key, label, show]) => (
              <div key={key} className="flex justify-between gap-4 border-b border-rule py-2 text-[0.8125rem]">
                <dt className="text-ink-2">{label}</dt>
                <dd className="num text-right">
                  {show(vault.policy)}
                  {vault.pendingPolicy && show(vault.pendingPolicy.policy) !== show(vault.policy) && (
                    <span className="block text-coral-deep">queued {show(vault.pendingPolicy.policy)}</span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </Section>

        {vault.positions.length > 0 && (
          <Section title="If liquidity thins">
            <Simulation vault={vault} />
          </Section>
        )}
      </div>
    </div>
  );
}
