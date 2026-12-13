"use client";

import { getAccount, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { useCallback, useEffect, useState } from "react";

/** The connected wallet's balance of one mint; null while disconnected or unknown. */
export function useTokenBalance(mint: string) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const [balance, setBalance] = useState<bigint | null>(null);

  const refresh = useCallback(async () => {
    if (!publicKey) return setBalance(null);
    try {
      const address = getAssociatedTokenAddressSync(new PublicKey(mint), publicKey);
      setBalance((await getAccount(connection, address)).amount);
    } catch (e) {
      // No token account yet means a balance of zero; anything else is unknown.
      setBalance((e as Error).name === "TokenAccountNotFoundError" ? 0n : null);
    }
  }, [connection, publicKey, mint]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { balance, refresh };
}
