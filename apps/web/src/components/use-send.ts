"use client";

import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { Transaction, type TransactionInstruction } from "@solana/web3.js";
import { useState } from "react";

export type SendState =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "done"; signature: string }
  | { kind: "error"; line: string };

/** Program errors arrive inside logs; surface the one line that names the cause. */
function explain(e: unknown): string {
  const text = e instanceof Error ? `${e.message} ${(e as { logs?: string[] }).logs?.join(" ") ?? ""}` : String(e);
  const anchor = /Error Message: ([^.]+)/.exec(text);
  if (anchor?.[1]) return anchor[1];
  if (/User rejected|rejected the request/i.test(text)) return "Rejected in the wallet";
  if (/insufficient lamports|no record of a prior credit/i.test(text)) return "This wallet needs devnet SOL for fees";
  if (/insufficient funds/i.test(text)) return "Balance is too low";
  return "The transaction failed";
}

export function useSend(onDone?: () => void) {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const [state, setState] = useState<SendState>({ kind: "idle" });

  async function send(build: () => Promise<TransactionInstruction[]>) {
    if (!publicKey) return;
    setState({ kind: "busy" });
    try {
      const latest = await connection.getLatestBlockhash("confirmed");
      const tx = new Transaction({ feePayer: publicKey, ...latest }).add(...(await build()));
      const signature = await sendTransaction(tx, connection);
      const result = await connection.confirmTransaction({ signature, ...latest }, "confirmed");
      if (result.value.err) throw new Error(JSON.stringify(result.value.err));
      setState({ kind: "done", signature });
      onDone?.();
    } catch (e) {
      setState({ kind: "error", line: explain(e) });
    }
  }
  return { send, state, publicKey, connection };
}
