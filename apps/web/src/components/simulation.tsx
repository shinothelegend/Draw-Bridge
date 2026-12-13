"use client";

import { Accent } from "@/components/accent";
import { deriveStatus, exitValue, tokenCap } from "@drawbridge/core";
import { useState } from "react";
import { usd } from "@/lib/format";
import type { VaultView } from "@/lib/types";
import { StaffGauge, StateTag } from "./ui";

/** What the same positions would be if every exit depth fell. Arithmetic only; nothing is sent. */
export function Simulation({ vault }: { vault: VaultView }) {
  const [drop, setDrop] = useState(50);
  const shocked = vault.positions.map((p) => {
    const depth = (BigInt(p.depthE6) * BigInt(100 - drop)) / 100n;
    const spot = BigInt(p.spotE6);
    const cap = tokenCap(BigInt(vault.spotNavE6), depth, BigInt(vault.policy.maxNavBpsPerToken), BigInt(vault.policy.depthKBps));
    return {
      symbol: p.symbol,
      spot,
      cap,
      exit: exitValue(spot, depth, BigInt(p.impactBps)),
      status: deriveStatus({
        paused: vault.paused,
        stale: p.stale,
        depthE6: depth,
        concTop10Bps: BigInt(p.concTop10Bps),
        concVetoBps: BigInt(vault.policy.concVetoBps),
        positionE6: spot,
        capE6: cap,
      }),
    };
  });
  const exitNav = shocked.reduce((sum, p) => sum + p.exit, BigInt(vault.bufferE6));
  const max = Math.max(1, ...shocked.flatMap((p) => [Number(p.spot), Number(p.cap)]));

  return (
    <div className="plate border-dashed p-4">
      <p className="text-xl">
        <Accent>Simulation</Accent>
      </p>
      <label className="mt-1 flex flex-wrap items-center gap-3" htmlFor="drop">
        <span>
          If every exit depth fell by <span className="num">{drop}%</span>
        </span>
        <input
          id="drop"
          type="range"
          min="0"
          max="95"
          step="5"
          value={drop}
          onChange={(e) => setDrop(Number(e.target.value))}
          className="min-h-11 flex-1 accent-(--color-brass)"
        />
      </label>
      <p className="num mt-2 text-lg">
        Exit-NAV {usd(vault.exitNavE6)} now, {usd(exitNav)} simulated
      </p>
      <ul className="mt-3 flex flex-col gap-3">
        {shocked.map((p) => (
          <li key={p.symbol} className="grid grid-cols-[4rem_1fr_5rem] items-center gap-3">
            <span>{p.symbol}</span>
            <StaffGauge
              value={Number(p.spot)}
              cap={Number(p.cap)}
              max={max}
              status={p.status}
              label={`Simulation: ${p.symbol} position ${usd(p.spot)} against cap ${usd(p.cap)}`}
            />
            <StateTag status={p.status} />
          </li>
        ))}
      </ul>
    </div>
  );
}
