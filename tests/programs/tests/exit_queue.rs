//! Redemption invariants: equal price, pro-rata fill, conservation, cash floor.

use drawbridge_exit_queue::{Epoch, Ticket};
use drawbridge_tests::*;
use solana_keypair::Keypair;
use solana_signer::Signer;

const EPOCH: u64 = 100;

/// Alice and Bob each deposit $5,000; the manager puts `invest` into one token.
fn world(invest: u64) -> (World, usize, Keypair, Keypair) {
    let mut w = World::new(0);
    let t = w.add_token();
    w.publish(t, 8_000 * USD, 1_000).unwrap();
    w.create_vault(default_policy());
    w.list_token(t).unwrap();
    let (alice, bob) = (w.funded(), w.funded());
    w.deposit(&alice, 5_000 * USD).unwrap();
    w.deposit(&bob, 5_000 * USD).unwrap();
    w.init_queue(EPOCH);
    w.buy(t, invest).unwrap();
    (w, t, alice, bob)
}

fn usdc_of(w: &World, k: &Keypair) -> u64 {
    w.balance(&ata(&k.pubkey(), &w.usdc))
}

fn end_epoch(w: &mut World, t: usize) {
    w.advance(EPOCH);
    w.publish(t, 8_000 * USD, 1_000).unwrap();
}

#[test]
fn redeemers_get_exit_nav_and_stayers_lose_nothing() {
    let (mut w, t, alice, bob) = world(4_000 * USD);
    w.request(&alice, 2_000 * USD).unwrap();
    expect_err(w.settle(), "EpochStillOpen");
    end_epoch(&mut w, t);
    w.settle().unwrap();
    let e: Epoch = w.read(&w.epoch(0));
    assert!(e.settled);
    assert_eq!(e.shares_filled, 2_000 * USD);
    assert!(e.exit_nav_e6 < 10_000 * USD, "exit value is below spot");
    assert_eq!(w.supply(&w.shares), 8_000 * USD);
    // What is left is worth the same per share as before the redemption.
    let left = e.exit_nav_e6 - e.usdc_filled;
    assert!(left as u128 * e.supply as u128 >= e.exit_nav_e6 as u128 * 8_000 * USD as u128);

    w.claim(&alice, 0).unwrap();
    assert_eq!(usdc_of(&w, &alice), e.usdc_filled);
    assert!(usdc_of(&w, &alice) < 2_000 * USD);
    let _ = bob;
}

#[test]
fn a_run_is_filled_pro_rata_whatever_the_claim_order() {
    let (mut w, t, alice, bob) = world(5_000 * USD);
    w.request(&alice, 5_000 * USD).unwrap();
    w.request(&bob, 5_000 * USD).unwrap();
    end_epoch(&mut w, t);
    w.settle().unwrap();

    let e: Epoch = w.read(&w.epoch(0));
    assert!(e.shares_filled < e.shares_requested, "not enough free cash");
    let vault = w.vault_state();
    assert!(vault.shortfall_e6 > 0);
    // Cash floor: at least 10% of spot NAV stays behind.
    assert!(vault.buffer_e6 >= 490 * USD);

    w.claim(&bob, 0).unwrap();
    w.claim(&alice, 0).unwrap();
    assert_eq!(usdc_of(&w, &alice), usdc_of(&w, &bob));
    assert!(usdc_of(&w, &alice) + usdc_of(&w, &bob) <= e.usdc_filled);
    expect_err(w.claim(&alice, 0), "WrongEpoch");
}

#[test]
fn unfilled_shares_roll_and_deleverage_pays_them() {
    let (mut w, t, alice, bob) = world(5_000 * USD);
    w.request(&alice, 5_000 * USD).unwrap();
    end_epoch(&mut w, t);
    w.settle().unwrap();
    w.request(&bob, 100 * USD).unwrap_or_else(|e| panic!("{e}"));
    let rolled: Epoch = w.read(&w.epoch(1));
    let first: Epoch = w.read(&w.epoch(0));
    assert_eq!(rolled.shares_requested, first.shares_requested - first.shares_filled + 100 * USD);

    let keeper = w.funded();
    for _ in 0..4 {
        if w.vault_state().shortfall_e6 == 0 {
            break;
        }
        let v = w.vault_state();
        let want = v.shortfall_e6 * 2;
        let amount = want.min(v.positions[0].amount).min(15_000 * USD);
        w.deleverage(&keeper, t, amount).unwrap();
        w.advance(25);
        w.publish(t, 8_000 * USD, 1_000).unwrap();
    }
    assert_eq!(w.vault_state().shortfall_e6, 0, "sales covered the queue");

    end_epoch(&mut w, t);
    w.settle().unwrap();
    let second: Epoch = w.read(&w.epoch(1));
    assert_eq!(second.shares_filled, second.shares_requested);

    w.claim(&alice, 0).unwrap();
    w.claim(&alice, 1).unwrap();
    let ticket: Ticket = w.read(&w.ticket(&alice.pubkey()));
    assert!(ticket.shares <= 1, "at most one unit of rounding dust: {}", ticket.shares);
    assert!(usdc_of(&w, &alice) > 4_800 * USD && usdc_of(&w, &alice) < 5_000 * USD);
}

#[test]
fn a_request_can_be_cancelled_only_before_the_cutoff() {
    let (mut w, t, alice, bob) = world(1_000 * USD);
    w.request(&alice, 1_000 * USD).unwrap();
    w.cancel(&alice).unwrap();
    assert_eq!(w.balance(&ata(&alice.pubkey(), &w.shares)), 5_000 * USD);
    let e: Epoch = w.read(&w.epoch(0));
    assert_eq!(e.shares_requested, 0);

    w.request(&bob, 1_000 * USD).unwrap();
    end_epoch(&mut w, t);
    expect_err(w.cancel(&bob), "CutoffPassed");
    expect_err(w.request(&alice, USD), "CutoffPassed");
}

#[test]
fn settlement_waits_for_fresh_prices() {
    let (mut w, t, alice, _) = world(4_000 * USD);
    w.request(&alice, 1_000 * USD).unwrap();
    w.advance(1_001);
    expect_err(w.settle(), "StaleSnapshot");
    w.publish(t, 8_000 * USD, 1_000).unwrap();
    w.settle().unwrap();
}

#[test]
fn a_cash_only_vault_redeems_in_full() {
    let mut w = World::new(0);
    w.create_vault(default_policy());
    let alice = w.funded();
    w.deposit(&alice, 1_000 * USD).unwrap();
    w.init_queue(EPOCH);
    w.request(&alice, 1_000 * USD).unwrap();
    w.advance(EPOCH);
    w.settle().unwrap();
    w.claim(&alice, 0).unwrap();
    assert_eq!(usdc_of(&w, &alice), 1_000 * USD);
    assert_eq!(w.supply(&w.shares), 0);
}

#[test]
fn only_the_queue_can_draw_redemption_cash() {
    let (mut w, _, alice, _) = world(1_000 * USD);
    let queue = w.queue();
    let (vault, usdc) = (w.vault, w.usdc);
    let thief_usdc = w.set_balance(&alice.pubkey(), &usdc, 0);
    let i = ix(
        drawbridge_vault::ID,
        drawbridge_vault::accounts::RedeemFill {
            queue: alice.pubkey(),
            vault,
            usdc_mint: usdc,
            shares_mint: w.shares,
            vault_usdc: ata(&vault, &usdc),
            queue_usdc: thief_usdc,
            token_program: TOKEN,
        },
        drawbridge_vault::instruction::RedeemFill { shares_requested: 1_000 * USD },
    );
    let i = with_remaining(i, &w.snapshots());
    expect_err(w.send(&[i], &[&alice]), "ConstraintSeeds");
    let _ = queue;
}
