"use client";

import {
  canonicalJson,
  computeSnapshot,
  sha256,
  toHex,
  type DepthConfig,
  type Evidence,
} from "@drawbridge/core";
import { fetchAccount, pda, type DepthSnapshot } from "@drawbridge/sdk";
import { useConnection } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { useState } from "react";
import depthConfig from "@config/depth.json";
import { usd } from "@/lib/format";

interface Check {
  name: string;
  yours: string;
  theirs: string;
  ok: boolean;
}

interface Result {
  against: "chain" | "record";
  checks: Check[];
  pools: { address: string; dex: string; depthE6: string; excluded: string | null }[];
}

interface Props {
  oracleConfig: string | null;
  onchainMint: string;
  record: { evidenceHash: string; depthE6: string; priceE12: string; concTop10Bps: number };
}

const clip = (hex: string) => `${hex.slice(0, 10)}…${hex.slice(-6)}`;

/**
 * Re-derives a published number in the browser: reads the snapshot from the chain directly,
 * downloads the inputs it committed to, hashes them and runs the same depth engine.
 */
export function Verify({ oracleConfig, onchainMint, record }: Props) {
  const { connection } = useConnection();
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const chain = oracleConfig
        ? await fetchAccount<DepthSnapshot>(
            connection,
            "oracle",
            "DepthSnapshot",
            pda.snapshot(new PublicKey(oracleConfig), new PublicKey(onchainMint)),
          )
        : null;
      const target = chain
        ? {
            evidenceHash: toHex(Uint8Array.from(chain.evidenceHash)),
            depthE6: String(chain.targetDepthE6),
            priceE12: String(chain.priceE12),
            concTop10Bps: chain.concTop10Bps,
          }
        : record;

      const res = await fetch(`/api/evidence/${target.evidenceHash}`, { cache: "no-store" });
      if (res.status === 404) throw new Error("The inputs for this snapshot have passed their 24-hour window.");
      if (!res.ok) throw new Error("The inputs could not be downloaded.");
      const { body } = (await res.json()) as { body: string };

      const inputs = JSON.parse(body) as Evidence;
      const config = depthConfig as DepthConfig;
      const [hash, configHash] = await Promise.all([sha256(body), sha256(canonicalJson(config))]);
      const numbers = computeSnapshot(inputs, config);
      const check = (name: string, yours: string, theirs: string, show = (s: string) => s): Check => ({
        name,
        yours: show(yours),
        theirs: show(theirs),
        ok: yours === theirs,
      });

      setResult({
        against: chain ? "chain" : "record",
        checks: [
          check("Input hash", toHex(hash), target.evidenceHash, clip),
          check("Constants hash", toHex(configHash), inputs.configHash, clip),
          check("Exit depth", String(numbers.depthE6), target.depthE6, (v) => usd(v)),
          check("Price, scaled 1e12", String(numbers.priceE12), target.priceE12),
          check("Top-10 holders, bps", String(numbers.concTop10Bps), String(target.concTop10Bps)),
        ],
        pools: numbers.pools.map((p) => ({
          address: p.address,
          dex: p.dex,
          depthE6: String(p.depthE6),
          excluded: p.excluded,
        })),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Verification could not run.");
    } finally {
      setBusy(false);
    }
  }

  const passed = result?.checks.every((c) => c.ok);
  return (
    <div className="plate p-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={busy}>
          {busy ? "Recomputing" : "Recompute in this browser"}
        </button>
        {result && (
          <p role="status" className={passed ? "font-medium text-open" : "font-medium text-raised"}>
            {passed ? "✓ All checks match" : "✗ Mismatch"}
          </p>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-bone-2">
          {error}
        </p>
      )}
      {result && (
        <>
          <p className="label mt-3">
            {result.against === "chain"
              ? "Compared with the snapshot account, read from the RPC by your browser."
              : "Nothing on chain yet: compared with the server’s record."}
          </p>
          <div className="scroll-x mt-2">
            <table className="table text-[0.8125rem]">
              <thead>
                <tr>
                  <th scope="col">Check</th>
                  <th scope="col">Recomputed</th>
                  <th scope="col">Published</th>
                  <th scope="col">
                    <span className="sr-only">Result</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {result.checks.map((c, i) => (
                  <tr key={c.name} className="rise" style={{ "--i": i } as React.CSSProperties}>
                    <td>{c.name}</td>
                    <td className="num">{c.yours}</td>
                    <td className="num">{c.theirs}</td>
                    <td className={c.ok ? "text-open" : "text-raised"}>{c.ok ? "✓ match" : "✗ differs"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
