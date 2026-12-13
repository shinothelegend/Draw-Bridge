# Video script, 3 minutes

Live site: https://draw-bridge-three.vercel.app

## Before you press record

1. Both cron-job.org jobs are saved. The top bar says "Attested" with a time under 8 minutes.
2. Phantom is set to **devnet** and holds a little devnet SOL for fees (https://faucet.solana.com).
3. You have done one deposit and one redeem request, so nothing is new to you on camera.
4. Browser at 100% zoom, full screen, bookmarks bar hidden. No settings files or keys on screen.
5. Open these tabs in order: home, Depth, the ANT page, the vault, Methodology.

Record only what the site shows. Do not stage or edit a number.

## Script

| Time | On screen | Do | Say |
|---|---|---|---|
| 0:00 | Home | Let the bridge run for a few seconds | "Small tokens show a price you often cannot sell at. A vault is only worth what it can actually sell. Drawbridge makes Solana programs enforce that." |
| 0:20 | Depth | Point at the Exit depth column | "Exit depth is how many dollars of a token can be sold before its price moves about two percent. We compute it from pool reserves. Data by CoinGecko API: pools, reserves, holders and prices." |
| 0:45 | ANT page | Scroll to the pools table and back | "This is one number and every pool behind it. Young pools and concentrated holders are discounted." |
| 1:05 | ANT page, Verify | Press **Recompute in this browser** and wait for the matches | "You do not have to trust us on the arithmetic. My browser reads the snapshot from Solana, downloads the inputs, hashes them and recomputes. All five match." |
| 1:30 | Vault | Point at a bar and its dark mark, then NAV at spot and at exit | "Each position is capped by the program against its exit depth. If depth falls, buying stops and anyone can sell the excess. The vault also shows what it is worth if sold now, not only at the last price." |
| 2:00 | Vault, Deposit | Connect, get test USDC, deposit, open the transaction | "A deposit on devnet, and the transaction on the explorer." |
| 2:25 | Redeem shares | Request a redemption | "Leaving queues by epoch and pays exit value, shared equally if cash is short, so early leavers cannot drain the people who stay." |
| 2:45 | Methodology | Scroll to the limits | "What it is not yet: devnet test tokens that mirror mainnet data, attestors run by our team, not audited." |

Keep the "Data by CoinGecko API" line in frame at least once: it is at the bottom of each page.
