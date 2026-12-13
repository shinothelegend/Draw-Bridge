/**
 * Server-side CoinGecko Pro client. The key travels only in the request header: it is never
 * part of a URL, an error message, a log line or a stored record.
 */
import type { z } from "zod";

export interface Fetched<T> {
  data: T;
  /** Request URL without credentials, safe to store and publish. */
  url: string;
  fetchedAt: string;
}

export class CoinGeckoError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
    reason: string,
  ) {
    super(`CoinGecko ${status || "request"} on ${path}: ${reason}`);
    this.name = "CoinGeckoError";
  }
}

export interface ClientOptions {
  apiKey: string;
  baseUrl?: string;
  /** Requests are spaced by 60000 / rpm milliseconds. The Analyst limit is 500. */
  rpm?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 5;

export class CoinGeckoClient {
  private nextSlot = 0;
  /** Requests sent, including retries. One REST call costs one credit. */
  calls = 0;

  constructor(private readonly opts: ClientOptions) {
    if (!opts.apiKey) throw new Error("COINGECKO_API_KEY is not set");
  }

  private async throttle(): Promise<void> {
    const gap = 60_000 / (this.opts.rpm ?? 350);
    const now = Date.now();
    const at = Math.max(now, this.nextSlot);
    this.nextSlot = at + gap;
    if (at > now) await this.sleep(at - now);
  }

  private sleep(ms: number): Promise<void> {
    return this.opts.sleep ? this.opts.sleep(ms) : new Promise((r) => setTimeout(r, ms));
  }

  async get<S extends z.ZodType>(
    path: string,
    schema: S,
    params: Record<string, string | number | boolean | undefined> = {},
  ): Promise<Fetched<z.infer<S>>> {
    const url = new URL((this.opts.baseUrl ?? "https://pro-api.coingecko.com/api/v3") + path);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));
    const doFetch = this.opts.fetchImpl ?? fetch;

    for (let attempt = 1; ; attempt++) {
      await this.throttle();
      this.calls++;
      let res: Response;
      try {
        res = await doFetch(url, {
          headers: { "x-cg-pro-api-key": this.opts.apiKey, accept: "application/json" },
          signal: AbortSignal.timeout(20_000),
        });
      } catch (e) {
        if (attempt >= MAX_ATTEMPTS) throw new CoinGeckoError(0, path, (e as Error).name);
        await this.sleep(2 ** attempt * 500);
        continue;
      }
      if (RETRYABLE.has(res.status) && attempt < MAX_ATTEMPTS) {
        const after = Number(res.headers.get("retry-after"));
        await this.sleep(after > 0 ? after * 1000 : 2 ** attempt * 500);
        continue;
      }
      if (!res.ok) throw new CoinGeckoError(res.status, path, res.statusText || "rejected");
      const parsed = schema.safeParse(await res.json());
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new CoinGeckoError(res.status, path, `unexpected shape at ${issue?.path.join(".")}`);
      }
      return { data: parsed.data, url: url.toString(), fetchedAt: new Date().toISOString() };
    }
  }
}
