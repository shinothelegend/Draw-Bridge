/** Devnet only: hands out test USDC from a wallet that holds nothing else of value. */
import { env, loadCluster, loadEnv, send } from "@drawbridge/runtime";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { isAddress } from "@/lib/server/respond";

const GRANT = 1_000_000_000n;
const CEILING = 5_000_000_000n;
const recent = new Map<string, number>();
const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function POST(request: Request) {
  loadEnv();
  const cluster = loadCluster();
  const secret = env("FAUCET_SECRET");
  if (!cluster || cluster.cluster === "mainnet-beta" || !secret) return fail("No faucet on this deployment", 404);

  const { owner } = (await request.json().catch(() => ({}))) as { owner?: string };
  if (!owner || !isAddress(owner)) return fail("Invalid wallet address", 400);
  if (Date.now() - (recent.get(owner) ?? 0) < 60_000) return fail("Wait a minute before asking again", 429);
  recent.set(owner, Date.now());

  try {
    const connection = new Connection(env("SOLANA_RPC_URL", cluster.rpcUrl), "confirmed");
    const faucet = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(secret) as number[]));
    const mint = new PublicKey(cluster.usdcMint);
    const user = new PublicKey(owner);
    const from = getAssociatedTokenAddressSync(mint, faucet.publicKey);
    const to = getAssociatedTokenAddressSync(mint, user);
    const held = await getAccount(connection, to).then((a) => a.amount, () => 0n);
    if (held >= CEILING) return fail("This wallet already has test USDC", 429);
    const signature = await send(
      connection,
      [
        createAssociatedTokenAccountIdempotentInstruction(faucet.publicKey, to, user, mint),
        createTransferInstruction(from, to, faucet.publicKey, GRANT),
      ],
      [faucet],
    );
    return Response.json({ signature });
  } catch (e) {
    console.error((e as Error).message);
    return fail("Faucet unavailable", 503);
  }
}
