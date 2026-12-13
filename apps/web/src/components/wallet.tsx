"use client";

import { ConnectionProvider, useWallet, WalletProvider } from "@solana/wallet-adapter-react";
import { useRef, useSyncExternalStore, type ReactNode } from "react";
import { short } from "@/lib/format";

/** Wallets announce themselves through the Wallet Standard; none are bundled. */
export function Providers({ endpoint, children }: { endpoint: string; children: ReactNode }) {
  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={[]} autoConnect>
        {children}
      </WalletProvider>
    </ConnectionProvider>
  );
}

const never = () => () => {};

export function WalletButton() {
  // Which wallets exist is only known in the browser, so the first render must not depend on it.
  const mounted = useSyncExternalStore(never, () => true, () => false);
  const { wallets, publicKey, select, disconnect, connecting } = useWallet();
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className="btn text-[0.8125rem]" onClick={() => dialog.current?.showModal()}>
        {publicKey ? <span className="num">{short(publicKey.toBase58())}</span> : connecting ? "Connecting" : "Connect wallet"}
      </button>
      <dialog
        ref={dialog}
        aria-label="Wallet"
        className="plate m-auto w-80 p-4 text-bone backdrop:bg-night/80"
        onClick={(e) => e.target === dialog.current && dialog.current?.close()}
      >
        <h2 className="mb-3 text-lg">{publicKey ? "Wallet" : "Connect a wallet"}</h2>
        <div className="flex flex-col gap-2">
          {publicKey ? (
            <>
              <p className="num text-xs break-all text-bone-2">{publicKey.toBase58()}</p>
              <button type="button" className="btn" onClick={() => void disconnect().then(() => dialog.current?.close())}>
                Disconnect
              </button>
            </>
          ) : mounted && wallets.length ? (
            wallets.map((w) => (
              <button
                key={w.adapter.name}
                type="button"
                className="btn justify-start"
                onClick={() => {
                  select(w.adapter.name);
                  dialog.current?.close();
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={w.adapter.icon} alt="" width={20} height={20} />
                {w.adapter.name}
              </button>
            ))
          ) : (
            <p className="text-bone-2">No Solana wallet found in this browser.</p>
          )}
          <button type="button" className="btn" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
      </dialog>
    </>
  );
}
