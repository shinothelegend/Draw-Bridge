/**
 * Attestor loop, for hosts that keep a process running.
 *
 *   pnpm attestor:dev            continuous
 *   pnpm attestor:dev -- --once  single pass
 */
import { env } from "@drawbridge/runtime";
import { createServer } from "node:http";
import { createAttestor } from "./cycle";

const SERVICE = "attestor";

async function main(): Promise<void> {
  const { cycle, store, close } = await createAttestor();

  if (process.argv.includes("--once")) {
    await cycle();
    await close();
    return;
  }

  const port = Number(env("PORT", "8787"));
  createServer((_, res) => {
    void store.health().then((rows) => {
      const self = rows.find((r) => r.service === SERVICE);
      res.writeHead(self?.ok ? 200 : 503, { "content-type": "application/json" });
      res.end(JSON.stringify(self ?? { service: SERVICE, ok: 0 }));
    });
  }).listen(port);

  const interval = Number(env("ATTEST_INTERVAL_S", "240")) * 1000;
  for (;;) {
    const started = Date.now();
    await cycle().catch(async (e) => {
      console.error((e as Error).message);
      await store.putHealth(SERVICE, false, (e as Error).message);
    });
    await new Promise((r) => setTimeout(r, Math.max(1_000, interval - (Date.now() - started))));
  }
}

await main();
