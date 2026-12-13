# CoinGecko credit budget

Plan: Analyst, 500,000 credits a month, 500 requests a minute. The client limits itself to 375 a
minute and backs off on 429. Only the attestor and the bootstrap call the API.

## Estimate

Computed from the call pattern in `services/attestor/src/collect.ts`, assuming one credit per
successful request. Not yet measured against a live key.

| Calls, per token | Refresh | Per day |
|---|---|---|
| token data, token pools, pools with composition | every cycle (240 s) | 1,080 |
| top holders, hourly candles | 30 min | 96 |
| holder-count history | 6 h | 4 |
| **total per token** | | **1,180** |

Watchlist discovery (megafilter) adds at most 12 requests a day (3 pages every 6 h).

| Tokens tracked | Per day | Per 30 days | Of plan |
|---|---|---|---|
| 8 | 9,452 | 283,560 | 57% |
| 12 | 14,172 | 425,160 | 85% |

The tracked set is the watchlist (8) plus any vault token no longer on it, so 8 is the usual case.
If usage runs high, raise `ATTEST_INTERVAL_S`, keeping it under the 1,500-slot snapshot age limit
(about 10 minutes).

## Measured

From the attestor's own count on 13 Dec 2026, with 8 tokens: 34 requests for a cycle that also
refreshed holders and candles, 24 for a cycle that did not.

On a hosted schedule of one cycle every 8 minutes this works out to about 5,100 requests a day, or
154,000 in 30 days (31% of the plan).
