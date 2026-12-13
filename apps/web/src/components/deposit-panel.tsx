"use client";

import { decimalToScaled, sharesForDeposit } from "@drawbridge/core";
import { builders } from "@drawbridge/sdk";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import Link from "next/link";
import { useState } from "react";
import { units, usd } from "@/lib/format";
import type { VaultView } from "@/lib/types";
import { SendStatus } from "./send-status";
import { useSend } from "./use-send";
import { useTokenBalance } from "./use-token-balance";

const parse = (text: string): bigint => {
  try {
    return decimalToScaled(text, 6);
  } catch {
    return 0n;
  }
};

export function DepositPanel({ vault, cluster, onDone }: { vault: VaultView; cluster: string; onDone: () => void }) {
  const [text, setText] = useState("");
  const usdc = useTokenBalance(vault.usdcMint);
  const shares = useTokenBalance(vault.sharesMint);
  const { send, state, publicKey, connection } = useSend(() => {
    void usdc.refresh();
    void shares.refresh();
    onDone();
  });
  const [faucet, setFaucet] = useState<string | null>(null);

  const amount = parse(text);
  const supply = BigInt(vault.supply);
  const minted = sharesForDeposit(amount, supply, BigInt(vault.spotNavE6)) ?? 0n;
  const blocked = vault.paused
    ? "Deposits are paused."
    : !vault.fresh
      ? "Prices are stale. Deposits resume with the next attestation."
      : null;
  const tooMuch = usdc.balance !== null && amount > usdc.balance;

  async function requestTestUsdc() {
    if (!publicKey) return;
    setFaucet("Sending");
    const res = await fetch("/api/faucet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ owner: publicKey.toBase58() }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    setFaucet(res.ok ? "1,000 test USDC sent" : (body.error ?? "Faucet unavailable"));
    void usdc.refresh();
  }

  return (
    <div className="plate p-4">
      <h2 className="text-lg">Deposit</h2>
      <form
        className="mt-3 flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!publicKey) return;
          void send(async () => {
            const mint = new PublicKey(vault.usdcMint);
            return [
              createAssociatedTokenAccountIdempotentInstruction(
                publicKey,
                getAssociatedTokenAddressSync(mint, publicKey),
                publicKey,
                mint,
              ),
              await builders(connection).deposit({
                depositor: publicKey,
                vault: new PublicKey(vault.address),
                usdcMint: mint,
                amountE6: amount,
                snapshots: vault.positions.map((p) => new PublicKey(p.snapshot)),
              }),
            ];
          });
        }}
      >
        <label className="label" htmlFor="deposit-amount">
          Test USDC{usdc.balance !== null && <span className="num"> (balance {units(usdc.balance, 6)})</span>}
        </label>
        <input
          id="deposit-amount"
          className="field num"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value.replace(/[^\d.]/g, ""))}
        />
        <dl className="num flex justify-between text-[0.8125rem] text-bone-2">
          <dt>Shares at spot NAV</dt>
          <dd>{units(minted, 6)}</dd>
        </dl>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={!publicKey || !!blocked || amount === 0n || tooMuch || state.kind === "busy"}
        >
          {!publicKey ? "Connect a wallet to deposit" : tooMuch ? "Balance is too low" : "Deposit"}
        </button>
      </form>
      {blocked && <p className="mt-2 text-[0.8125rem] text-capped">{blocked}</p>}
      <SendStatus state={state} done="Deposited" cluster={cluster} />

      {publicKey && (
        <div className="mt-2 flex flex-col gap-1 border-t border-rule pt-3">
          <button type="button" className="btn text-[0.8125rem]" onClick={() => void requestTestUsdc()}>
            Get test USDC
          </button>
          <p aria-live="polite" className="text-[0.8125rem] text-bone-3">
            {faucet ?? (
              <>
                Fees need devnet SOL from the{" "}
                <a className="link" href="https://faucet.solana.com" target="_blank" rel="noreferrer">
                  Solana faucet
                </a>
              </>
            )}
          </p>
        </div>
      )}

      {shares.balance !== null && shares.balance > 0n && supply > 0n && (
        <p className="num mt-3 border-t border-rule pt-3 text-[0.8125rem]">
          You hold {units(shares.balance, 6)} shares, {usd((shares.balance * BigInt(vault.spotNavE6)) / supply)} at spot.
        </p>
      )}
      <p className="mt-3">
        <Link className="link" href={`/vaults/${vault.address}/exit`}>
          Redeem shares
        </Link>
      </p>
      <p className="mt-2 text-[0.8125rem] text-bone-3">Deposits price at spot NAV; redemptions at Exit-NAV.</p>
    </div>
  );
}
