/** One keeper pass over one vault. */
import { send, type Store } from "@drawbridge/runtime";
import {
  ata,
  fetchAccount,
  pda,
  valuate,
  type Builders,
  type DepthSnapshot,
  type Epoch,
  type Pool,
  type Queue,
  type Vault,
} from "@drawbridge/sdk";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  getAccount,
} from "@solana/spl-token";
import { Connection, Keypair, PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { deleveragePlan, priceSync } from "./plan.js";

export interface Ctx {
  connection: Connection;
  operator: Keypair;
  sdk: Builders;
  store: Store;
}

async function record(
  ctx: Ctx,
  kind: string,
  vault: PublicKey,
  mint: PublicKey | null,
  detail: string,
  instructions: TransactionInstruction[],
): Promise<void> {
  const signature = await send(ctx.connection, instructions, [ctx.operator]);
  await ctx.store.addActivity({
    id: signature,
    kind,
    vault: vault.toBase58(),
    mint: mint?.toBase58() ?? null,
    detail,
    signature,
  });
  console.log(`${kind} ${detail} ${signature}`);
}

async function syncPool(ctx: Ctx, snapshot: DepthSnapshot, usdcMint: PublicKey, decimals: number) {
  const mint = snapshot.mint;
  const address = pda.pool(mint, usdcMint);
  const pool = await fetchAccount<Pool>(ctx.connection, "cpmm", "Pool", address);
  if (!pool) return;
  const [token, usdc] = await Promise.all([
    getAccount(ctx.connection, ata(address, mint)),
    getAccount(ctx.connection, ata(address, usdcMint)),
  ]);
  const trade = priceSync(token.amount, usdc.amount, snapshot.priceE12, decimals);
  if (!trade) return;

  const me = ctx.operator.publicKey;
  const input = trade.tokenToUsdc ? mint : usdcMint;
  const instructions = [
    ...[mint, usdcMint].map((m) =>
      createAssociatedTokenAccountIdempotentInstruction(me, ata(me, m), me, m),
    ),
    createMintToInstruction(input, ata(me, input), me, trade.amountIn),
    await ctx.sdk.swap({
      user: me,
      tokenMint: mint,
      usdcMint,
      amountIn: trade.amountIn,
      minOut: 0n,
      tokenToUsdc: trade.tokenToUsdc,
    }),
  ];
  const signature = await send(ctx.connection, instructions, [ctx.operator]);
  console.log(`synced ${mint.toBase58().slice(0, 6)} pool ${signature}`);
}

export async function loadVault(ctx: Ctx, address: PublicKey) {
  const vault = await fetchAccount<Vault>(ctx.connection, "vault", "Vault", address);
  if (!vault) throw new Error(`vault ${address.toBase58()} not found`);
  const snapshots = await Promise.all(
    vault.positions.map(async (p) => {
      const s = await fetchAccount<DepthSnapshot>(ctx.connection, "oracle", "DepthSnapshot", p.snapshot);
      if (!s) throw new Error(`snapshot ${p.snapshot.toBase58()} not found`);
      return s;
    }),
  );
  const slot = BigInt(await ctx.connection.getSlot("confirmed"));
  return { vault, snapshots, slot, val: valuate(vault, snapshots, slot) };
}

export async function keepVault(ctx: Ctx, address: PublicKey): Promise<void> {
  const { vault, snapshots, slot, val } = await loadVault(ctx, address);
  const keys = vault.positions.map((p) => p.snapshot);

  for (const [i, s] of snapshots.entries()) {
    if (!val.positions[i]!.stale) {
      await syncPool(ctx, s, vault.usdcMint, vault.positions[i]!.decimals);
    }
  }

  const sale = deleveragePlan(vault, val, slot);
  if (sale) {
    const position = vault.positions[sale.index]!;
    const me = ctx.operator.publicKey;
    await record(ctx, "deleverage", address, position.mint, `$${(Number(sale.valueE6) / 1e6).toFixed(2)}`, [
      createAssociatedTokenAccountIdempotentInstruction(me, ata(me, vault.usdcMint), me, vault.usdcMint),
      await ctx.sdk.deleverage({
        vault: address,
        usdcMint: vault.usdcMint,
        tokenMint: position.mint,
        caller: me,
        amountIn: sale.amount,
        snapshots: keys,
      }),
    ]);
  } else if (val.positions.some((p, i) => p.status !== vault.positions[i]!.status)) {
    const changes = val.positions
      .filter((p, i) => p.status !== vault.positions[i]!.status)
      .map((p) => p.status)
      .join(", ");
    await record(ctx, "status", address, null, changes, [
      await ctx.sdk.poke({ vault: address, snapshots: keys }),
    ]);
  }

  const queueAddress = pda.queue(address);
  const queue = await fetchAccount<Queue>(ctx.connection, "queue", "Queue", queueAddress);
  if (!queue || vault.paused || !val.fresh) return;
  const epoch = await fetchAccount<Epoch>(
    ctx.connection,
    "queue",
    "Epoch",
    pda.epoch(queueAddress, queue.currentEpoch),
  );
  // Empty epochs are left alone: the next redeemer rolls them in their own transaction.
  if (!epoch || epoch.settled || slot < epoch.endSlot || epoch.sharesRequested === 0n) return;
  await record(ctx, "settle", address, null, `epoch ${epoch.id}`, [
    await ctx.sdk.settleEpoch({
      caller: ctx.operator.publicKey,
      vault: address,
      usdcMint: vault.usdcMint,
      currentEpoch: epoch.id,
      snapshots: keys,
    }),
  ]);
}
