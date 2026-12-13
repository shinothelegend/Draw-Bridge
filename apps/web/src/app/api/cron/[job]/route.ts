/**
 * For hosts that cannot keep a process running: an outside scheduler calls /api/cron/attest, which
 * attests and then runs the keeper. /api/cron/keep runs the keeper alone, if wanted more often.
 * Off unless CRON_SECRET is set.
 */
import { createAttestor } from "@drawbridge/attestor/cycle";
import { createKeeper } from "@drawbridge/keeper/pass";
import { env, loadEnv } from "@drawbridge/runtime";
import { createHash, timingSafeEqual } from "node:crypto";
import { after } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function keep() {
  const keeper = await createKeeper();
  try {
    await keeper.pass();
  } finally {
    await keeper.close();
  }
}

async function attest() {
  const attestor = await createAttestor();
  try {
    await attestor.cycle();
  } finally {
    await attestor.close();
  }
  await keep();
}

const JOBS = { attest, keep } as const;

const running = new Set<string>();
const digest = (s: string) => createHash("sha256").update(s).digest();

export async function GET(request: Request, { params }: { params: Promise<{ job: string }> }) {
  loadEnv();
  const { job } = await params;
  const secret = env("CRON_SECRET");
  if (!secret || !Object.hasOwn(JOBS, job)) return Response.json({ error: "Not found" }, { status: 404 });
  if (!timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`))) {
    return Response.json({ error: "Not allowed" }, { status: 401 });
  }
  if (running.has(job)) return Response.json({ status: "already running" });
  running.add(job);
  // Answered at once, because free schedulers give up after 30 seconds; the work carries on.
  after(async () => {
    try {
      await JOBS[job as keyof typeof JOBS]();
    } catch (e) {
      console.error(`${job}: ${(e as Error).message}`);
    } finally {
      running.delete(job);
    }
  });
  return Response.json({ status: "started" }, { status: 202 });
}
