# Before mainnet

Nothing here is deployed to mainnet. Unchecked items are not done.

## In the code
- [x] Cluster chosen by configuration; no devnet address is compiled into the programs
- [x] Deposit ceiling per vault (`max_tvl_e6`)
- [x] Guardian pause; only the guardian resumes
- [x] Timelock on any loosening of policy
- [x] Stale oracle means reduce-only
- [ ] Swap adapter for a mainnet venue (the vault currently trades only the devnet test pool)
- [ ] Token-2022 mints, or an explicit refusal of them at listing
- [ ] Concentrated-liquidity depth read from ticks instead of a flat factor
- [ ] Constants in `config/depth.json` fitted against recorded depth and realised slippage

## Operations
- [ ] Independent attestors, each with their own data access and keys
- [ ] Registry, oracle and upgrade authorities held by a Squads multisig
- [ ] Guardian key held apart from the manager key
- [ ] External audit of all programs
- [ ] Verifiable build published for each program
- [ ] Alerts on stale snapshots, failed cycles and pause events
- [ ] Written permission from CoinGecko covering derived values stored on chain

## Shadow mode
- [ ] Attestors publish mainnet snapshots that no vault acts on, for at least two weeks
- [ ] Compare attested depth with slippage actually paid on real sales

## Dependencies
`pnpm audit --prod` on 2026-12-13 reports four advisories, all transitive through Solana
JavaScript libraries. `toml` and `uuid` are overridden to patched versions in `pnpm-workspace.yaml`.

- [ ] `bigint-buffer` (high), under `@solana/spl-token`: no patched release exists
- [ ] `stream-json` (three moderate), under `jayson` in `@solana/web3.js`: the fix is a major
      version; `jayson` is used here only as an RPC client
