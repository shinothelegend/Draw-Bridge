# Invariants

Each line is a property the programs hold, with the test that fails if it stops holding.
Program tests are in `tests/programs/tests/` (LiteSVM, against the compiled programs); math tests
in `crates/drawbridge-math/src/tests.rs`.

## Attestation

| # | Property | Test |
|---|---|---|
| A1 | A snapshot changes only with signatures from a threshold of distinct, active, registered attestors | `quorum_publishes_the_signed_values`, `one_signature_is_not_a_quorum`, `the_same_attestor_cannot_count_twice`, `an_unregistered_key_is_rejected`, `an_exiting_attestor_stops_counting_at_once`, `nobody_joins_the_quorum_without_the_admin` |
| A2 | The stored values are the signed values, byte for byte | `submitted_values_must_be_the_signed_values` |
| A3 | Only a whole, single, self-contained signature counts: one signature, all indices `u16::MAX`, offsets in bounds | `signature_data_must_be_whole_single_and_self_contained`, `offsets_into_another_instruction_are_rejected` |
| A4 | Signature instructions after the submit instruction do not count | `signatures_after_the_submit_instruction_do_not_count` |
| A5 | Epochs strictly increase and old observations are refused | `a_replayed_epoch_is_rejected`, `old_observations_are_rejected` |
| A6 | Depth cuts apply at once; increases ramp | `depth_cuts_are_immediate_and_increases_ramp`, `stale_depth_is_zero_and_increases_ramp` |
| A7 | Two different signed payloads for one token and slot slash the signer; an honest signer cannot be slashed | `two_conflicting_signatures_slash_the_stake`, `honest_attestors_cannot_be_slashed`, `equivocation_needs_same_slot_and_different_payload` |

Only instructions owned by the native Ed25519 program are read as signatures
(`programs/drawbridge_oracle/src/lib.rs`, the `program_id` check in the signer loop). That line has
no dedicated negative test: building one needs a second program that accepts arbitrary data.

## Vault

| # | Property | Test |
|---|---|---|
| V1 | A position after a buy is at most `min(max NAV share × NAV, k × exit depth)` | `the_cap_is_the_smaller_of_nav_share_and_depth`, `cap_respects_both_limits` |
| V2 | USDC floor and long-tail ceiling hold after every buy | `the_cash_floor_and_longtail_limit_hold` |
| V3 | A swap worse than the attested price by more than the slippage limit fails | `a_swap_far_from_the_attested_price_is_rejected` |
| V4 | Stale data means reduce-only: no buys, deposits or forced sales | `stale_data_is_reduce_only` |
| V5 | Anyone may sell down a position that depth or concentration no longer supports | `a_depth_drop_raises_the_token_and_anyone_can_sell_it_down`, `concentration_above_the_veto_sells_to_zero` |
| V6 | Listing refuses concentrated or stale tokens | `listing_refuses_concentrated_or_stale_tokens` |
| V7 | Only the manager rebalances | `only_the_manager_trades` |
| V8 | Accounting is internal; donations do not move the share price | `first_deposit_is_one_to_one_and_donations_do_not_move_the_price` |
| V9 | Tightening is instant; loosening, including mixed changes, waits for the timelock | `tightening_is_instant_and_loosening_waits`, `a_mixed_change_is_treated_as_loosening` |
| V10 | A pause stops trading; only the guardian resumes | `pause_stops_trading_and_only_the_guardian_resumes` |

## Exit queue

| # | Property | Test |
|---|---|---|
| Q1 | Redeemers are paid Exit-NAV and remaining holders lose nothing | `redeemers_get_exit_nav_and_stayers_lose_nothing` |
| Q2 | Pro rata when short, whatever order claims arrive in | `a_run_is_filled_pro_rata_whatever_the_claim_order` |
| Q3 | Unfilled shares roll to the next epoch | `unfilled_shares_roll_and_deleverage_pays_them` |
| Q4 | Requests cancel only before the cutoff | `a_request_can_be_cancelled_only_before_the_cutoff` |
| Q5 | No settlement on stale prices | `settlement_waits_for_fresh_prices` |
| Q6 | A vault holding only USDC redeems in full | `a_cash_only_vault_redeems_in_full` |
| Q7 | Redemption cash leaves the vault only through the queue | `only_the_queue_can_draw_redemption_cash` |
| Q8 | A fill never pays more than the shares are worth or the cash available | `epoch_fill_conserves_value` |
| Q9 | Value at exit never exceeds spot and rises with depth | `exit_value_never_exceeds_spot`, `exit_value_grows_with_depth` |

## Arithmetic

The TypeScript engine (attestors, browser) and the Rust math (programs) agree on every vector in
`tests/golden/vectors.json`. Regenerate with `pnpm golden`, check with `cargo test -p drawbridge-math`.
