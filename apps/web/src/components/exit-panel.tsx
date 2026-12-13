"use client";

import { decimalToScaled } from "@drawbridge/core";
import { builders, fetchAccount, pda, type Epoch, type Ticket } from "@drawbridge/sdk";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { useCallback, useEffect, useState } from "react";
import { slotsToText, units, usd } from "@/lib/format";
import type { VaultView } from "@/lib/types";
import { SendStatus } from "./send-status";
import { Nameplate, Section } from "./ui";
import { usePoll } from "./use-poll";
import { useSend } from "./use-send";
import { useTokenBalance } from "./use-token-balance";

interface Mine {
  shares: bigint;
  nextEpoch: bigint;
  settled: boolean;
}

export function ExitPanel({ initial, cluster }: { initial: VaultView; cluster: string }) {
  const { data: vault, refresh } = usePoll(`/api/vault/${initial.address}`, initial, 10_000);
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const shares = useTokenBalance(vault.sharesMint);
  const [mine, setMine] = useState<Mine | null>(null);
  const [text, setText] = useState("");

  const loadTicket = useCallback(async () => {
    if (!publicKey) return setMine(null);
    const queue = pda.queue(new PublicKey(vault.address));
    const ticket = await fetchAccount<Ticket>(connection, "queue", "Ticket", pda.ticket(queue, publicKey));
    if (!ticket || ticket.shares === 0n) return setMine(null);
    const epoch = await fetchAccount<Epoch>(connection, "queue", "Epoch", pda.epoch(queue, ticket.nextEpoch));
    setMine({ shares: ticket.shares, nextEpoch: ticket.nextEpoch, settled: !!epoch?.settled });
  }, [connection, publicKey, vault.address]);

  useEffect(() => {
    void loadTicket().catch(() => setMine(null));
  }, [loadTicket, vault.slot]);

  const { send, state } = useSend(() => {
    void shares.refresh();
    void loadTicket();
    void refresh();
  });

  const queue = vault.queue;
  if (!queue) return <p className="plate mt-6 p-4 text-bone-2">This vault has no exit queue yet.</p>;

  const epoch = queue.currentEpoch;
  const left = BigInt(epoch.endSlot) - BigInt(vault.slot);
  const closed = left <= 0n;
  // A finished epoch with no requests is rolled over by whoever redeems next.
  const needsRoll = closed && epoch.sharesRequested === "0";
  const supply = BigInt(vault.supply);
  const perShare = supply > 0n ? (BigInt(vault.exitNavE6) * 1_000_000n) / supply : 0n;

  let amount = 0n;
  try {
    amount = decimalToScaled(text, 6);
  } catch {
    amount = 0n;
  }
  const claimable = mine?.settled ? mine : null;
  const waiting = mine && !mine.settled;
  const vaultKey = new PublicKey(vault.address);
  const usdcMint = new PublicKey(vault.usdcMint);
  const snapshots = vault.positions.map((p) => new PublicKey(p.snapshot));

  const request = () =>
    send(async () => {
      const sdk = builders(connection);
      const roll = needsRoll
        ? [await sdk.settleEpoch({ caller: publicKey!, vault: vaultKey, usdcMint, currentEpoch: BigInt(epoch.id), snapshots })]
        : [];
      return [
        ...roll,
        await sdk.requestRedeem({
          owner: publicKey!,
          vault: vaultKey,
          currentEpoch: BigInt(epoch.id) + (needsRoll ? 1n : 0n),
          shares: amount,
        }),
      ];
    });

  const blocked =
    !publicKey || amount === 0n || state.kind === "busy" || (closed && !needsRoll) || !!claimable ||
    (shares.balance !== null && amount > shares.balance);

  return (
    <>
      <div className="mt-6">
        <Nameplate
          readings={[
            { label: "Epoch", value: epoch.id },
            { label: "Cutoff", value: closed ? "passed" : `in ${slotsToText(left)}`, note: `slot ${epoch.endSlot}` },
            { label: "Requested", value: units(epoch.sharesRequested, 6), note: "shares" },
            { label: "One share at exit", value: usd(perShare), note: "now; priced again at settlement" },
          ]}
        />
      </div>

      <div className="mt-8 grid gap-8 md:grid-cols-2">
        <div className="plate p-4">
          <h2 className="text-lg">Request redemption</h2>
          <form
            className="mt-3 flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (publicKey) void request();
            }}
          >
            <label className="label" htmlFor="redeem-amount">
              Shares{shares.balance !== null && <span className="num"> (balance {units(shares.balance, 6)})</span>}
            </label>
            <input
              id="redeem-amount"
              className="field num"
              inputMode="decimal"
              autoComplete="off"
              value={text}
              onChange={(e) => setText(e.target.value.replace(/[^\d.]/g, ""))}
            />
            <p className="num text-[0.8125rem] text-bone-2">About {usd((amount * perShare) / 1_000_000n)} at the current Exit-NAV</p>
            <button type="submit" className="btn btn-primary" disabled={blocked}>
              {!publicKey
                ? "Connect a wallet to redeem"
                : claimable
                  ? "Claim first"
                  : closed && !needsRoll
                    ? "Settling"
                    : "Request redemption"}
            </button>
          </form>
          <SendStatus state={state} done="Confirmed" cluster={cluster} />
        </div>

        <div className="plate p-4">
          <h2 className="text-lg">Your request</h2>
          {!mine && <p className="mt-3 text-bone-2">{publicKey ? "Nothing queued." : "Connect a wallet to see your request."}</p>}
          {mine && publicKey && (
            <div className="mt-3 flex flex-col gap-3">
              <p className="num">
                {units(mine.shares, 6)} shares in epoch {String(mine.nextEpoch)}
              </p>
              {claimable && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    void send(async () => [
                      await builders(connection).claim({ owner: publicKey, vault: vaultKey, usdcMint, epoch: claimable.nextEpoch }),
                    ])
                  }
                >
                  Claim epoch {String(claimable.nextEpoch)}
                </button>
              )}
              {waiting && !closed && (
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    void send(async () => [
                      await builders(connection).cancelRedeem({ owner: publicKey, vault: vaultKey, currentEpoch: BigInt(epoch.id) }),
                    ])
                  }
                >
                  Cancel request
                </button>
              )}
              {waiting && closed && <p className="text-bone-2">The cutoff has passed. Settlement is next.</p>}
            </div>
          )}
        </div>
      </div>

      <Section title="Settled epochs">
        {queue.past.length ? (
          <div className="scroll-x">
            <table className="table text-[0.8125rem]">
              <thead>
                <tr>
                  <th scope="col">Epoch</th>
                  <th scope="col" className="r">
                    Requested
                  </th>
                  <th scope="col" className="r">
                    Filled
                  </th>
                  <th scope="col" className="r">
                    Paid
                  </th>
                </tr>
              </thead>
              <tbody>
                {queue.past.map((e) => (
                  <tr key={e.id}>
                    <td className="num">{e.id}</td>
                    <td className="num r">{units(e.sharesRequested, 6)}</td>
                    <td className="num r">{units(e.sharesFilled, 6)}</td>
                    <td className="num r">{usd(e.usdcFilled)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="plate p-4 text-bone-2">No epoch has been settled yet.</p>
        )}
      </Section>
    </>
  );
}
