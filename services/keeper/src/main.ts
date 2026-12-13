/** Keeper loop, for hosts that keep a process running. */
import { env } from "@drawbridge/runtime";
import { createKeeper } from "./pass";

async function main(): Promise<void> {
  const { pass, close } = await createKeeper();
  const interval = Number(env("KEEPER_INTERVAL_S", "30")) * 1000;

  for (;;) {
    await pass();
    if (process.argv.includes("--once")) break;
    await new Promise((r) => setTimeout(r, interval));
  }
  await close();
}

await main();
