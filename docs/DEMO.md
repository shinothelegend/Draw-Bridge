# Demo script, 3 minutes

Record only against the live deployment with real readings. Do not stage values: show whatever the
system shows.

| Time | Screen | Say |
|---|---|---|
| 0:00 | `/` | A vault is worth what it can sell. The line under the bridge is the live state of the vault's largest position. |
| 0:20 | `/depth` | These tokens were picked from CoinGecko's pool filter. Depth is how much can be sold before the price moves 2%. |
| 0:40 | `/depth/[mint]` | Pools, ages and holder concentration behind one number. |
| 1:00 | Verify panel | The browser reads the on-chain snapshot, fetches the inputs, hashes them and recomputes. Five checks. |
| 1:30 | `/vaults/[id]` | Each position against its cap, both enforced by the program. NAV at spot and at exit differ by the cost of leaving. |
| 2:00 | Deposit | Get test USDC, deposit, open the transaction on the explorer. |
| 2:25 | `/vaults/[id]/exit` | Redemptions queue and pay Exit-NAV, pro rata. |
| 2:45 | `/methodology` | Limits: team-run attestors, approximated concentrated liquidity, not audited. |

Say "Data by CoinGecko API" once, and keep the attribution visible in frame.
