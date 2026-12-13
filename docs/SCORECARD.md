# Self-score, after deployment (2026-12-13)

Judged with the `idea-judge` method against the listing's five criteria, taken from the project brief
(the listing page was not re-read today). No weights are given, so they count equally. Scored on what
runs today. A prior-art search was not done.

| Criterion | Before | Now | Evidence | What costs points |
|---|---|---|---|---|
| Usefulness | 7 | 7 | A specific failure (a vault marked at a price it cannot sell at) with a program-level answer | No user or protocol has tried it |
| CoinGecko data at work | 4 | 8 | Live depth, price, concentration, volatility and watchlist; the browser recomputes a snapshot and matches the chain | Concentrated liquidity is a flat factor; little history recorded yet |
| Execution | 4 | 7.5 | Live site, CI passes, scheduled refresh running, a deposit, redemption and claim made through the site | Depends on an outside scheduler and a free database |
| Solana integration | 7 | 8 | Five programs deployed, quorum verification, adversarial tests, exit queue used on devnet | A limit being enforced is proven only in tests |
| Design and demo | 6 | 6 | One distinct concept, live readings on screen | No video; the mascot can cover figures while scrolling |
| **Mean** | **5.6** | **7.3** | | |

Below 7.5, so not yet a strong entry. In order of what would raise it:

1. The video. Design and demo.
2. Show a limit actually biting (a position over its cap being sold down) with its transaction, if
   the market produces one. Do not stage it.

## Lighthouse

13.8.0 on a local production build with no data: performance 97, accessibility 100, best practices
96, SEO 100. Not yet repeated against the live site.
