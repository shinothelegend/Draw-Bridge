# Self-score, midpoint (2026-12-13)

Judged with the `idea-judge` method against the listing's five criteria. The listing gives no
weights, so they count equally. Scored on what runs today, not on the plan. A prior-art search was
not done.

| Criterion | Score | Evidence | What costs points |
|---|---|---|---|
| Usefulness | 7 | A specific failure (a vault marked at a price it cannot sell at) with a program-level answer | No user or protocol has tried it |
| CoinGecko data at work | 4 | Depth, price, concentration and volatility all come from it; nothing works without it | No live call has been made yet |
| Execution | 4 | Tests and a local end-to-end run pass from the README | Nothing deployed; a judge sees empty screens |
| Solana integration | 7 | Five programs, quorum verification by introspection, adversarial tests | Not on devnet; no transaction links |
| Design and demo | 6 | One distinct concept, three widths checked | Only empty states seen; no video |
| **Mean** | **5.6** | | |

## Order of work
1. Put the API key in `.env` and run the attestor against live data. Lifts CoinGecko and design.
2. Deploy to devnet and bootstrap. Lifts execution and Solana.
3. Host it, record the video, add screenshots with real readings.

## Landing page, Lighthouse 13.8.0 (2026-12-13)

Local production build, headless Chrome, empty data state: performance 97, accessibility 100,
best practices 96, SEO 100. The one console error found (no favicon) has since been fixed; the
scores were not re-run after that. Repeat against the live deployment with real readings.
