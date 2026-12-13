"use client";

import Link from "next/link";
import { ago, pct, price, usd } from "@/lib/format";
import type { Watchlist } from "@/lib/types";
import { Failure } from "./failure";
import { Empty, StaffGauge, TokenMark } from "./ui";
import { usePoll } from "./use-poll";

export function WatchTable({ initial }: { initial: Watchlist }) {
  const { data, failed, refresh } = usePoll("/api/watchlist", initial);
  const { rows } = data;
  const deepest = Math.max(1, ...rows.map((r) => Number(r.depthE6)));

  if (!rows.length) {
    return (
      <Empty line="No measurement yet.">
        <p className="num text-[0.8125rem] text-ink-3">pnpm attestor:dev</p>
      </Empty>
    );
  }
  return (
    <>
      {failed && <Failure line="Refresh failed. Showing the last reading." retry={() => void refresh()} />}
      <div className="scroll-x">
        <table className="table">
          <caption className="sr-only">Exit depth by token, deepest first</caption>
          <thead>
            <tr>
              <th scope="col">Token</th>
              <th scope="col" className="r">
                Price
              </th>
              <th scope="col" className="r">
                Exit depth
              </th>
              <th scope="col" className="w-56">
                Against the deepest
              </th>
              <th scope="col" className="r">
                Top 10 hold
              </th>
              <th scope="col" className="r">
                Daily volatility
              </th>
              <th scope="col" className="r">
                Pools
              </th>
              <th scope="col" className="r">
                Read
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.mint} className="rise" style={{ "--i": i } as React.CSSProperties}>
                <td>
                  <Link href={`/depth/${r.mint}`} className="inline-flex min-h-11 items-center hover:text-coral-deep">
                    <TokenMark symbol={r.symbol} name={r.name} />
                  </Link>
                </td>
                <td className="num r">{price(r.priceE12)}</td>
                <td className="num r">{usd(r.depthE6)}</td>
                <td>
                  <StaffGauge value={Number(r.depthE6)} max={deepest} label={`${r.symbol} exit depth ${usd(r.depthE6)}`} />
                </td>
                <td className="num r">{pct(r.concTop10Bps)}</td>
                <td className="num r">{pct(r.volBps)}</td>
                <td className="num r">{r.poolsCounted}</td>
                <td className="num r text-ink-3" suppressHydrationWarning>
                  {ago(r.computedAt)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
