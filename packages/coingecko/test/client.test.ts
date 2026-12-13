import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CoinGeckoClient, CoinGeckoError } from "../src/client.js";

// Transport behaviour only: the responses here are control-flow stubs, not market data.
const KEY = "test-key-not-real";
const client = (responses: Response[], seen: { url: string; key: string | null }[] = []) =>
  new CoinGeckoClient({
    apiKey: KEY,
    rpm: 60_000,
    sleep: async () => {},
    fetchImpl: (async (url: URL, init: RequestInit) => {
      seen.push({ url: String(url), key: new Headers(init.headers).get("x-cg-pro-api-key") });
      return responses.shift()!;
    }) as typeof fetch,
  });
const ok = () => new Response(JSON.stringify({ a: 1 }), { status: 200 });
const schema = z.object({ a: z.number() });

describe("client", () => {
  it("retries a rate limit and counts every request", async () => {
    const cg = client([new Response("", { status: 429 }), ok()]);
    await expect(cg.get("/x", schema)).resolves.toMatchObject({ data: { a: 1 } });
    expect(cg.calls).toBe(2);
  });
  it("sends the key only as a header", async () => {
    const seen: { url: string; key: string | null }[] = [];
    const res = await client([ok()], seen).get("/x", schema, { b: 2 });
    expect(seen[0]!.key).toBe(KEY);
    expect(seen[0]!.url).not.toContain(KEY);
    expect(res.url).toBe("https://pro-api.coingecko.com/api/v3/x?b=2");
  });
  it("never puts the key in an error", async () => {
    const err = await client([new Response("", { status: 401 })])
      .get("/x", schema)
      .catch((e: unknown) => e as CoinGeckoError);
    expect(err).toBeInstanceOf(CoinGeckoError);
    expect(JSON.stringify(err) + String(err)).not.toContain(KEY);
  });
  it("rejects an unexpected shape", async () => {
    const cg = client([new Response('{"a":"no"}', { status: 200 })]);
    await expect(cg.get("/x", schema)).rejects.toThrow("unexpected shape at a");
  });
});
