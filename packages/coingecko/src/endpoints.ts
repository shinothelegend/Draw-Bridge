/**
 * The endpoints Drawbridge reads, with only the fields it uses.
 * Parameter names and shapes follow https://docs.coingecko.com/reference/<slug>.md
 */
import { z } from "zod";
import type { CoinGeckoClient } from "./client";

const NETWORK = "solana";
const text = z.union([z.string(), z.number()]).transform(String);
const maybeText = text.nullish().transform((v) => v ?? null);
const ref = z.object({ data: z.object({ id: z.string() }) }).nullish();

export const poolSchema = z.object({
  id: z.string(),
  attributes: z.object({
    address: z.string(),
    name: z.string(),
    pool_created_at: z.string().nullish(),
    reserve_in_usd: maybeText,
    base_token_price_usd: maybeText,
    quote_token_price_usd: maybeText,
    base_token_liquidity_usd: maybeText,
    quote_token_liquidity_usd: maybeText,
    volume_usd: z.object({ h24: maybeText }).nullish(),
  }),
  relationships: z.object({ base_token: ref, quote_token: ref, dex: ref }),
});
export type Pool = z.infer<typeof poolSchema>;

const includedSchema = z.object({
  id: z.string(),
  type: z.string(),
  attributes: z.object({
    address: z.string().nullish(),
    name: z.string().nullish(),
    symbol: z.string().nullish(),
    decimals: z.number().nullish(),
    image_url: z.string().nullish(),
  }),
});

const poolList = z.object({ data: z.array(poolSchema), included: z.array(includedSchema).nullish() });

const tokenSchema = z.object({
  data: z.object({
    attributes: z.object({
      address: z.string(),
      name: z.string(),
      symbol: z.string(),
      decimals: z.number(),
      image_url: z.string().nullish(),
      coingecko_coin_id: z.string().nullish(),
      price_usd: maybeText,
      total_reserve_in_usd: maybeText,
    }),
  }),
});

const holdersSchema = z.object({
  data: z.object({
    attributes: z.object({
      last_updated_at: z.string().nullish(),
      holders: z.array(
        z.object({
          rank: z.number(),
          address: z.string(),
          label: z.string().nullish(),
          percentage: text,
        }),
      ),
    }),
  }),
});

const holdersChartSchema = z.object({
  data: z.object({
    attributes: z.object({ token_holders_list: z.array(z.tuple([z.union([z.string(), z.number()]), z.number()])) }),
  }),
});

const ohlcvSchema = z.object({
  data: z.object({ attributes: z.object({ ohlcv_list: z.array(z.array(z.number())) }) }),
});

const usageSchema = z.object({
  plan: z.string(),
  rate_limit_request_per_minute: z.number(),
  monthly_call_credit: z.number(),
  current_total_monthly_calls: z.number(),
  current_remaining_monthly_calls: z.number(),
});

export const endpoints = (cg: CoinGeckoClient) => ({
  usage: () => cg.get("/key", usageSchema),

  /** Analyst plan. Server-side discovery filters. */
  megafilter: (p: {
    reserveMinUsd: number;
    reserveMaxUsd?: number;
    volumeMinUsd: number;
    ageMinHours: number;
    fdvMaxUsd?: number;
    page?: number;
  }) =>
    cg.get("/onchain/pools/megafilter", poolList, {
      networks: NETWORK,
      reserve_in_usd_min: p.reserveMinUsd,
      reserve_in_usd_max: p.reserveMaxUsd,
      h24_volume_usd_min: p.volumeMinUsd,
      pool_created_hour_min: p.ageMinHours,
      fdv_usd_max: p.fdvMaxUsd,
      sort: "h24_volume_usd_desc",
      include: "base_token,quote_token,dex",
      page: p.page ?? 1,
    }),

  token: (mint: string) => cg.get(`/onchain/networks/${NETWORK}/tokens/${mint}`, tokenSchema),

  tokenPools: (mint: string) =>
    cg.get(`/onchain/networks/${NETWORK}/tokens/${mint}/pools`, poolList, {
      include: "base_token,quote_token,dex",
    }),

  /** Composition gives the USD actually sitting on each side of each pool. */
  poolsWithComposition: (addresses: string[]) =>
    cg.get(`/onchain/networks/${NETWORK}/pools/multi/${addresses.join(",")}`, poolList, {
      include_composition: true,
    }),

  topHolders: (mint: string, holders = 30) =>
    cg.get(`/onchain/networks/${NETWORK}/tokens/${mint}/top_holders`, holdersSchema, { holders }),

  holdersChart: (mint: string, days: "7" | "30" | "max" = "30") =>
    cg.get(`/onchain/networks/${NETWORK}/tokens/${mint}/holders_chart`, holdersChartSchema, { days }),

  hourlyOhlcv: (mint: string, limit: number) =>
    cg.get(`/onchain/networks/${NETWORK}/tokens/${mint}/ohlcv/hour`, ohlcvSchema, {
      limit,
      currency: "usd",
    }),
});

export type Endpoints = ReturnType<typeof endpoints>;

/** `solana_<address>` -> `<address>` */
export const addressOf = (id: string | undefined): string => (id ? id.slice(id.indexOf("_") + 1) : "");
