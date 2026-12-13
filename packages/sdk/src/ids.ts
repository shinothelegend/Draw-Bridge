import { PublicKey } from "@solana/web3.js";
import cpmm from "./idl/devnet_cpmm.json" with { type: "json" };
import queue from "./idl/drawbridge_exit_queue.json" with { type: "json" };
import oracle from "./idl/drawbridge_oracle.json" with { type: "json" };
import registry from "./idl/drawbridge_registry.json" with { type: "json" };
import vault from "./idl/drawbridge_vault.json" with { type: "json" };

export const IDL = { registry, oracle, vault, queue, cpmm };

export const PROGRAM_ID = {
  registry: new PublicKey(registry.address),
  oracle: new PublicKey(oracle.address),
  vault: new PublicKey(vault.address),
  queue: new PublicKey(queue.address),
  cpmm: new PublicKey(cpmm.address),
};
