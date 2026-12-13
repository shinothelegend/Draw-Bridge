# Drawbridge

Solana vaults for long-tail tokens whose risk limits are enforced by programs, sized by **exit
depth**: how much can actually be sold. Built for the Long Tail hackathon (Trading & Financial
Markets).

[![Data by CoinGecko API](apps/web/public/coingecko.svg)](https://www.coingecko.com/en/api)
[Data by CoinGecko API](https://www.coingecko.com/en/api)

**Live on devnet: https://draw-bridge-three.vercel.app**

**Video (2 minutes): https://youtu.be/0FSVy1-OChs**

![Home: the vault's largest position, priced at the last price and if sold now](docs/screenshots/home.jpg)

| | |
|---|---|
| ![Exit depth per token](docs/screenshots/depth.jpg) | ![Vault positions against their caps](docs/screenshots/vault.jpg) |
| Exit depth per token | Positions against program caps |

![A snapshot recomputed in the browser, matching the chain](docs/screenshots/verify.jpg)

Captured from the live site on 13 December 2026 with `node scripts/screenshots.mjs`.

## Status

| Part | State |
|---|---|
| Programs | Built and tested: LiteSVM tests and a local-validator end-to-end run |
| Devnet deployment | Five programs and one vault live on devnet |
| Attestor and keeper | Run against the live API and devnet; hosted as routes that a scheduler calls |
| Web app | [Live](https://draw-bridge-three.vercel.app) on devnet |
| Video | [Watch on YouTube](https://youtu.be/0FSVy1-OChs) |

## How it works

1. **Measure.** Attestors read a token's pools, holders and price from CoinGecko and compute exit
   depth: for each pool, `R × i / (1 − i)` with `R` the value on the other side and `i = 2%`,
   discounted for young pools, concentrated-liquidity venues and concentrated holders.
2. **Attest.** A quorum signs the result. The oracle program verifies the signatures by instruction
   introspection and stores it with a hash of the inputs.
3. **Enforce.** A position is capped at `min(max NAV share × NAV, k × depth)`. When depth falls,
   buys stop and anyone may sell the excess. Stale data means reduce-only.
4. **Redeem.** Exits queue by epoch and are paid at **Exit-NAV**, what the holdings would fetch if
   sold, pro rata when USDC is short. Deposits price at spot NAV.

The web app's Verify panel repeats step 1 in the browser from the stored inputs and compares hash and
values with the chain.

## How CoinGecko API is used

All calls are server-side, from the attestor, to `https://pro-api.coingecko.com/api/v3`
(Analyst plan). The data is the product: without it there is no depth, no cap and no price.

| Endpoint | Used for |
|---|---|
| `/onchain/pools/megafilter` | Choosing the watchlist: active pools inside the long-tail band |
| `/onchain/networks/solana/tokens/{mint}` | Price, decimals, name |
| `/onchain/networks/solana/tokens/{mint}/pools` | Which pools hold the token |
| `/onchain/networks/solana/pools/multi/{addresses}` with composition | Reserves on each side, pool age, DEX |
| `/onchain/networks/solana/tokens/{mint}/top_holders` | Concentration discount and veto |
| `/onchain/networks/solana/tokens/{mint}/ohlcv/hour` | Realised volatility |
| `/onchain/networks/solana/tokens/{mint}/holders_chart` | Holder history on the token page |

Raw responses are kept at most 24 hours. Credit use is estimated in
[docs/CREDIT_BUDGET.md](docs/CREDIT_BUDGET.md).

## How Solana is used

| Program | Address | Does | Transaction |
|---|---|---|---|
| `drawbridge_registry` | [`89bzk5ZSB6FGhJkGabYkT3ducVBf8UP1NvmdFBPDVM3`](https://explorer.solana.com/address/89bzk5ZSB6FGhJkGabYkT3ducVBf8UP1NvmdFBPDVM3?cluster=devnet) | Attestors, stake, equivocation slashing | [deploy](https://explorer.solana.com/tx/4XYxopywzbVLLtvSESQe3HDsvpSytQjsiB7X9hjk1A5nNWPBzXV4hNtYr3HryRP9QZkvDbQNBh49U3aYSoSC4zAy?cluster=devnet) |
| `drawbridge_oracle` | [`4xG5f9abFd6rZfduT2qpk8kRsqybgVXhpfZ7mSZ6sLiM`](https://explorer.solana.com/address/4xG5f9abFd6rZfduT2qpk8kRsqybgVXhpfZ7mSZ6sLiM?cluster=devnet) | Ed25519 quorum, depth snapshots, ramp, staleness | [deploy](https://explorer.solana.com/tx/3NF6YXVBAirKPks7e3NWjg4EW7MTQCCHzyJ3L2vkcTZ6PT3pkWvdF7W33m6cgjP5RucYL3dcgcyvjBwG8vSDaiqS?cluster=devnet) |
| `drawbridge_vault` | [`8XfAut45fxcKDTaX47r7rsCkHciaf3XGKgi1XAgpEwJi`](https://explorer.solana.com/address/8XfAut45fxcKDTaX47r7rsCkHciaf3XGKgi1XAgpEwJi?cluster=devnet) | Caps, trades, deleverage, timelock, pause | [deploy](https://explorer.solana.com/tx/4cYtMrqFCDE8moH4YK9Fw8AsVTZNPLyyKmt2Y3BjfsKJRPmjeN4hbYyRWq27WyeexyMJX4dQVciwujj172hvHqAf?cluster=devnet) |
| `drawbridge_exit_queue` | [`5fBtWyYMWdK27QQMavsgh5iojEsAiqXsqyRCKaCaxEkj`](https://explorer.solana.com/address/5fBtWyYMWdK27QQMavsgh5iojEsAiqXsqyRCKaCaxEkj?cluster=devnet) | Epoch redemptions at Exit-NAV | [deploy](https://explorer.solana.com/tx/2qKmSaKTYBgrM9FynHEmTjWYuWsU5ZasoZqK6v5GhRUexCwAxWoAhqYGCwUqeAVHZyf7rjjGVQe1buigAjWcMFMJ?cluster=devnet) |
| `devnet_cpmm` | [`A8oqtFRXTcAdccDo4xS8SEYZerrVaXrRCjwJpFkwWasL`](https://explorer.solana.com/address/A8oqtFRXTcAdccDo4xS8SEYZerrVaXrRCjwJpFkwWasL?cluster=devnet) | Constant-product pool for devnet trading | [deploy](https://explorer.solana.com/tx/3sxrw2V1GLX4XVUqZ4xYqbDPQ9DGG89YX89FA5T4npA1LBpZ43DsWCAu2WczaT1TZMZCaSskivHwyB93zWpjyNRa?cluster=devnet) |

All are on devnet. The vault is [`J7c9AJWS319MN87JSwU9ZqDTUeRCR3Vfy33MhYHWN9Pm`](https://explorer.solana.com/address/J7c9AJWS319MN87JSwU9ZqDTUeRCR3Vfy33MhYHWN9Pm?cluster=devnet), its oracle configuration
[`BoNtT5yjcFr4GQdhJj5joUQ4qNJH3ANxcjQ1En4dY24M`](https://explorer.solana.com/address/BoNtT5yjcFr4GQdhJj5joUQ4qNJH3ANxcjQ1En4dY24M?cluster=devnet).
The web app connects any Wallet Standard wallet for deposits and redemptions.

### A deposit and a redemption on devnet

Made on 13 December 2026 through the live site with a Phantom test wallet.

| Step | Amount | Transaction |
|---|---|---|
| Deposit at spot NAV | 100 test USDC | [transaction](https://explorer.solana.com/tx/2naUNGM4iGsjYLL5Bj5ArCoMSBVEuQ9SACVTRk9o8jkfJM4zcY3UuF3uumQhwBVRCraCaJHB8rDst3fApHuwGSNF?cluster=devnet) |
| Redemption request | 20 shares | [transaction](https://explorer.solana.com/tx/58ZvpXv2AAeyiNbC1YRTdEw8ajMYtwKVg6RgtCcsZZKgG94v6Y95xZd4FYwZVn51rWUeghm173t5ZyZo7jxkjKV?cluster=devnet) |
| Claim at Exit-NAV | 19.88 test USDC | [transaction](https://explorer.solana.com/tx/XtRraA9f676KndRSqhgnW7FenqfZukRjKiF73G57M3HHoA8HHV4oxtvG84TK9yaMgDQ2tamKrsMevx1NJpHPnvb?cluster=devnet) |

## Devnet disclosure

Devnet has no real long-tail markets. Vaults trade **test tokens** in test pools. Each test token
mirrors one mainnet token (`config/mint_map.json`): its depth, price and holder figures are that
token's real mainnet data, the pool is seeded from its measured liquidity, and a keeper holds the
pool price at the attested price. The app labels this.

## Run it

Needs Node 24, pnpm 12, and for the programs Rust, Solana CLI and Anchor 1.2 (Linux, macOS or WSL).

```bash
pnpm install
pnpm test            # TypeScript packages and services
pnpm typecheck
```

Programs:

```bash
anchor build --ignore-keys
cargo test           # math, golden vectors, program tests
```

End to end on a local validator, in two terminals:

```bash
bash scripts/validator.sh
pnpm --filter @drawbridge/e2e e2e
```

With live data (needs `COINGECKO_API_KEY` in `.env`, see `.env.example`):

```bash
cp .env.example .env
pnpm attestor:dev    # computes and stores; publishes once a cluster config exists
pnpm dev             # http://localhost:3000
```

Deploying your own copy to devnet: run `anchor keys sync`, `anchor build`,
`anchor deploy --provider.cluster devnet`, then `pnpm bootstrap` (creates keys under `secrets/`,
test mints, pools and a vault, and writes `config/cluster.devnet.json`), then `pnpm keeper:dev`.
`docker compose up` runs the web app, attestor and keeper with Postgres.

## Hosting on Vercel

Vercel runs no long-running processes, so an outside scheduler does the attestor's and keeper's work
by calling two routes that are off unless `CRON_SECRET` is set.

1. Import the repository with **Root Directory** `apps/web`, and add a Postgres database (Neon), which
   sets `DATABASE_URL`.
2. Run `node scripts/vercel-env.mjs` and paste `secrets/vercel.env` into the project's environment
   variables.
3. In a scheduler such as cron-job.org, call `/api/cron/attest` every 8 minutes (it runs the keeper
   too) with the header `Authorization: Bearer <CRON_SECRET>`. Snapshots expire after about 10 minutes, and
   a shorter interval would use up the free plan's monthly CPU allowance in under a month.

The host then holds the CoinGecko key and the signing keys, which is acceptable for a devnet demo and
not for real funds.

## Limits

- Depth is an estimate and does not guarantee a fill.
- Concentrated liquidity is approximated by a flat factor, not read from ticks.
- **The team runs every attestor.** The quorum protects against a lost or misused key, not against
  the operator.
- Reserve history is not available, so past depth exists only from when recording began.
- The constants are labelled assumptions, not fitted results.
- The programs are not audited. See [docs/MAINNET_CHECKLIST.md](docs/MAINNET_CHECKLIST.md).

## Layout

```
programs/            five Anchor programs
crates/              fixed-point math shared by the programs
packages/            core (TS math and engine), coingecko, sdk, runtime
services/            attestor, keeper
apps/web/            Next.js app
tests/               program tests, golden vectors, local end-to-end
scripts/art/         renders the mascot, bridge and island images in apps/web/public/art (node scripts/art/render.mjs)
docs/                design, invariants, credit budget, mainnet checklist, demo script
```
