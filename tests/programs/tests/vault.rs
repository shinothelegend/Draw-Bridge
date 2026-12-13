//! Caps, sell-only states, permissionless deleverage, timelock and pause.

use drawbridge_tests::*;
use drawbridge_vault::TokenStatus;
use solana_keypair::Keypair;
use solana_signer::Signer;

/// $10,000 deposited, one listed token with $3,000 of attested depth.
fn world() -> (World, usize, Keypair) {
    let mut w = World::new(0);
    let t = w.add_token();
    w.publish(t, 3_000 * USD, 1_000).unwrap();
    w.create_vault(default_policy());
    w.list_token(t).unwrap();
    let alice = w.funded();
    w.deposit(&alice, 10_000 * USD).unwrap();
    (w, t, alice)
}

fn held(w: &World) -> u64 {
    w.vault_state().positions[0].amount
}

#[test]
fn first_deposit_is_one_to_one_and_donations_do_not_move_the_price() {
    let (mut w, _, alice) = world();
    assert_eq!(w.balance(&ata(&alice.pubkey(), &w.shares)), 10_000 * USD);
    let (vault, usdc) = (w.vault, w.usdc);
    // Donate straight into the token account: internal accounting ignores it.
    w.set_balance(&vault, &usdc, 1_000_000 * USD);
    let bob = w.funded();
    w.deposit(&bob, 500 * USD).unwrap();
    assert_eq!(w.balance(&ata(&bob.pubkey(), &w.shares)), 500 * USD);
}

#[test]
fn the_cap_is_the_smaller_of_nav_share_and_depth() {
    let (mut w, t, _) = world();
    // NAV allows $5,000 but depth only $3,000.
    expect_err(w.buy(t, 3_100 * USD), "CapExceeded");
    w.buy(t, 2_900 * USD).unwrap();
    assert!(held(&w) > 5_700 * USD && held(&w) <= 5_800 * USD);
    assert_eq!(w.vault_state().positions[0].status, TokenStatus::Capped);
    expect_err(w.buy(t, 200 * USD), "CapExceeded");
}

#[test]
fn the_cash_floor_and_longtail_limit_hold() {
    let (mut w, t, _) = world();
    w.publish(t, 100_000 * USD, 1_000).unwrap();
    let mut policy = default_policy();
    policy.max_nav_bps_per_token = 10_000;
    w.svm.expire_blockhash();
    w.propose_policy(policy).unwrap();
    w.advance(500);
    w.publish(t, 100_000 * USD, 1_000).unwrap();
    w.apply_policy().unwrap();
    expect_err(w.buy(t, 8_200 * USD), "LongtailExceeded");

    policy.max_longtail_bps = 10_000;
    w.propose_policy(policy).unwrap();
    w.advance(500);
    w.publish(t, 100_000 * USD, 1_000).unwrap();
    w.apply_policy().unwrap();
    expect_err(w.buy(t, 9_100 * USD), "BufferFloor");
    w.buy(t, 8_900 * USD).unwrap();
}

#[test]
fn only_the_manager_trades() {
    let (mut w, t, alice) = world();
    expect_err(w.rebalance_as(&alice, t, true, 100 * USD), "Unauthorized");
}

#[test]
fn stale_data_is_reduce_only() {
    let (mut w, t, alice) = world();
    w.buy(t, 1_000 * USD).unwrap();
    w.advance(1_001);
    expect_err(w.buy(t, 100 * USD), "StaleSnapshot");
    expect_err(w.deposit(&alice, USD), "StaleSnapshot");
    let keeper = w.funded();
    expect_err(w.deleverage(&keeper, t, USD), "StaleSnapshot");
    let half = held(&w) / 2;
    w.sell(t, half).unwrap();
}

#[test]
fn a_depth_drop_raises_the_token_and_anyone_can_sell_it_down() {
    let (mut w, t, _) = world();
    w.buy(t, 2_900 * USD).unwrap();
    let keeper = w.funded();
    expect_err(w.deleverage(&keeper, t, USD), "NothingToDeleverage");

    w.publish(t, 1_000 * USD, 1_000).unwrap();
    expect_err(w.buy(t, USD), "BuyBlocked");
    // Excess is about $1,900 but one call may only sell the $1,000 depth.
    expect_err(w.deleverage(&keeper, t, 2_100 * USD), "ChunkTooLarge");
    let before = held(&w);
    w.deleverage(&keeper, t, 1_990 * USD).unwrap();
    assert_eq!(held(&w), before - 1_990 * USD);
    let paid = w.balance(&ata(&keeper.pubkey(), &w.usdc));
    assert!(paid > 0 && paid < 3 * USD, "bounty is 20 bps of proceeds: {paid}");
    expect_err(w.deleverage(&keeper, t, USD), "Cooldown");
}

#[test]
fn concentration_above_the_veto_sells_to_zero() {
    let (mut w, t, _) = world();
    w.buy(t, 1_000 * USD).unwrap();
    w.publish(t, 3_000 * USD, 7_000).unwrap();
    expect_err(w.buy(t, USD), "BuyBlocked");
    let keeper = w.funded();
    let all = held(&w);
    w.deleverage(&keeper, t, all).unwrap();
    assert_eq!(held(&w), 0);
}

#[test]
fn listing_refuses_concentrated_or_stale_tokens() {
    let (mut w, _, _) = world();
    let bad = w.add_token();
    w.publish(bad, 3_000 * USD, 9_000).unwrap();
    let admin = w.admin.insecure_clone();
    let propose = |w: &World| {
        ix(
            drawbridge_vault::ID,
            drawbridge_vault::accounts::ProposeToken {
                authority: w.admin.pubkey(),
                vault: w.vault,
                shares_mint: w.shares,
            },
            drawbridge_vault::instruction::ProposeToken { mint: w.tokens[bad].mint },
        )
    };
    let i = propose(&w);
    w.send(&[i], &[&admin]).unwrap();
    expect_err(w.apply_token(bad), "TimelockRunning");
    w.advance(500);
    expect_err(w.apply_token(bad), "ConcentrationVeto");
}

#[test]
fn tightening_is_instant_and_loosening_waits() {
    let (mut w, t, _) = world();
    let mut tighter = default_policy();
    tighter.depth_k_bps = 5_000;
    w.propose_policy(tighter).unwrap();
    assert_eq!(w.vault_state().policy.depth_k_bps, 5_000);
    expect_err(w.buy(t, 1_600 * USD), "CapExceeded");

    w.propose_policy(default_policy()).unwrap();
    assert_eq!(w.vault_state().policy.depth_k_bps, 5_000, "still pending");
    expect_err(w.apply_policy(), "TimelockRunning");
    w.advance(500);
    w.publish(t, 3_000 * USD, 1_000).unwrap();
    w.apply_policy().unwrap();
    w.buy(t, 1_600 * USD).unwrap();
}

#[test]
fn a_mixed_change_is_treated_as_loosening() {
    let (mut w, _, _) = world();
    let mut mixed = default_policy();
    mixed.depth_k_bps = 1;
    mixed.max_nav_bps_per_token = 9_000;
    w.propose_policy(mixed).unwrap();
    assert_eq!(w.vault_state().policy, default_policy());
}

#[test]
fn pause_stops_trading_and_only_the_guardian_resumes() {
    let (mut w, t, alice) = world();
    let admin = w.admin.insecure_clone();
    let guardian = w.guardian.insecure_clone();
    assert!(w.set_pause(&alice, true).is_err());
    w.set_pause(&admin, true).unwrap();
    expect_err(w.buy(t, USD), "Paused");
    expect_err(w.deposit(&alice, USD), "Paused");
    expect_err(w.set_pause(&admin, false), "Unauthorized");
    w.set_pause(&guardian, false).unwrap();
    w.buy(t, USD).unwrap();
}

/// The pool is not trusted: a trade more than the slippage limit worse than the attested price fails.
#[test]
fn a_swap_far_from_the_attested_price_is_rejected() {
    let (mut w, t, _) = world();
    w.buy(t, 1_000 * USD).unwrap();
    let (pool, mint, usdc) = (w.tokens[t].pool, w.tokens[t].mint, w.usdc);
    let (tokens, cash) = (w.balance(&w.tokens[t].pool_token), w.balance(&w.tokens[t].pool_usdc));

    // Pool quotes the token 20% dear: buying is refused.
    w.set_balance(&pool, &usdc, cash / 5 * 6);
    assert!(w.buy(t, 500 * USD).is_err());

    // Pool quotes the token 20% cheap: selling is refused.
    w.set_balance(&pool, &usdc, cash / 5 * 4);
    let some = held(&w) / 4;
    assert!(w.sell(t, some).is_err());

    // Back at the attested price the same sale goes through.
    w.set_balance(&pool, &usdc, cash);
    w.set_balance(&pool, &mint, tokens);
    w.svm.expire_blockhash();
    w.sell(t, some).unwrap();
}
