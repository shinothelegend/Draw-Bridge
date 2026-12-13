//! Quorum verification, replay protection, ramp and slashing, including hostile inputs.

use drawbridge_oracle::DepthSnapshot;
use drawbridge_registry::Registry;
use drawbridge_tests::*;
use solana_keypair::Keypair;
use solana_signer::Signer;

fn world() -> (World, usize) {
    let mut w = World::new(0);
    let t = w.add_token();
    (w, t)
}

#[test]
fn quorum_publishes_the_signed_values() {
    let (mut w, t) = world();
    w.publish(t, 5_000 * USD, 2_500).unwrap();
    let s: DepthSnapshot = w.read(&w.tokens[t].snapshot);
    assert_eq!(s.epoch, 1);
    assert_eq!(s.target_depth_e6, 5_000 * USD);
    assert_eq!(s.conc_top10_bps, 2_500);
    assert_eq!(s.signers_bitmap, 0b011);
}

#[test]
fn one_signature_is_not_a_quorum() {
    let (mut w, t) = world();
    let args = w.args(t, USD, 0);
    let msg = w.message(&args);
    let ixs = [ed25519_ix(&w.attestors[0], &msg), w.submit_ix(args)];
    expect_err(w.send_admin(&ixs), "QuorumNotMet");
}

#[test]
fn the_same_attestor_cannot_count_twice() {
    let (mut w, t) = world();
    let args = w.args(t, USD, 0);
    let msg = w.message(&args);
    let ixs = [
        ed25519_ix(&w.attestors[0], &msg),
        ed25519_ix(&w.attestors[0], &msg),
        w.submit_ix(args),
    ];
    expect_err(w.send_admin(&ixs), "DuplicateSigner");
}

#[test]
fn an_unregistered_key_is_rejected() {
    let (mut w, t) = world();
    let args = w.args(t, USD, 0);
    let msg = w.message(&args);
    let ixs = [
        ed25519_ix(&w.attestors[0], &msg),
        ed25519_ix(&Keypair::new(), &msg),
        w.submit_ix(args),
    ];
    expect_err(w.send_admin(&ixs), "UnknownSigner");
}

#[test]
fn submitted_values_must_be_the_signed_values() {
    let (mut w, t) = world();
    let signed = w.args(t, USD, 0);
    let msg = w.message(&signed);
    let mut inflated = signed;
    inflated.depth_e6 = 1_000_000 * USD;
    let ixs = [
        ed25519_ix(&w.attestors[0], &msg),
        ed25519_ix(&w.attestors[1], &msg),
        w.submit_ix(inflated),
    ];
    expect_err(w.send_admin(&ixs), "MessageMismatch");
}

/// The precompile happily verifies bytes living in another instruction; the program must not.
#[test]
fn offsets_into_another_instruction_are_rejected() {
    let (mut w, t) = world();
    let args = w.args(t, USD, 0);
    let msg = w.message(&args);
    let real = ed25519_ix(&w.attestors[0], &msg);
    let pointer = ed25519_ix_with_indices(&w.attestors[0], &msg, [0, 0, 0]);
    let ixs = [real, pointer, w.submit_ix(args)];
    expect_err(w.send_admin(&ixs), "BadSignatureInstruction");
}

#[test]
fn signatures_after_the_submit_instruction_do_not_count() {
    let (mut w, t) = world();
    let args = w.args(t, USD, 0);
    let msg = w.message(&args);
    let ixs = [
        ed25519_ix(&w.attestors[0], &msg),
        w.submit_ix(args),
        ed25519_ix(&w.attestors[1], &msg),
    ];
    expect_err(w.send_admin(&ixs), "QuorumNotMet");
}

#[test]
fn a_replayed_epoch_is_rejected() {
    let (mut w, t) = world();
    let args = w.args(t, USD, 0);
    let msg = w.message(&args);
    let ixs = [
        ed25519_ix(&w.attestors[0], &msg),
        ed25519_ix(&w.attestors[1], &msg),
        w.submit_ix(args),
    ];
    w.send_admin(&ixs).unwrap();
    expect_err(w.send_admin(&ixs), "EpochNotIncreasing");
}

#[test]
fn old_observations_are_rejected() {
    let (mut w, t) = world();
    let args = w.args(t, USD, 0);
    let msg = w.message(&args);
    w.advance(51);
    let ixs = [
        ed25519_ix(&w.attestors[0], &msg),
        ed25519_ix(&w.attestors[1], &msg),
        w.submit_ix(args),
    ];
    expect_err(w.send_admin(&ixs), "ObservationTooOld");
}

#[test]
fn an_exiting_attestor_stops_counting_at_once() {
    let (mut w, t) = world();
    let leaver = w.attestors[1].insecure_clone();
    let admin = w.admin.insecure_clone();
    let out = ix(
        drawbridge_registry::ID,
        drawbridge_registry::accounts::BeginDeregister { caller: leaver.pubkey(), registry: w.registry },
        drawbridge_registry::instruction::BeginDeregister { attestor: leaver.pubkey() },
    );
    w.send(&[out], &[&leaver]).unwrap();
    expect_err(w.publish(t, USD, 0), "InactiveSigner");

    let finish = ix(
        drawbridge_registry::ID,
        drawbridge_registry::accounts::FinishDeregister { attestor: leaver.pubkey(), registry: w.registry },
        drawbridge_registry::instruction::FinishDeregister {},
    );
    expect_err(w.send(std::slice::from_ref(&finish), &[&leaver]), "CooldownRunning");
    w.advance(100);
    let before = w.lamports(&leaver.pubkey());
    // The admin pays the fee so the stake refund is visible exactly.
    w.send(&[finish], &[&admin, &leaver]).unwrap();
    assert_eq!(w.lamports(&leaver.pubkey()), before + 2_000_000);
}

#[test]
fn depth_cuts_are_immediate_and_increases_ramp() {
    let mut w = World::new(100);
    let t = w.add_token();
    w.publish(t, 10_000 * USD, 0).unwrap();
    let at = |w: &World| {
        let s: DepthSnapshot = w.read(&w.tokens[t].snapshot);
        s.effective_depth(w.now(), 1_000)
    };
    assert_eq!(at(&w), 0);
    w.advance(50);
    assert_eq!(at(&w), 5_000 * USD);
    w.advance(50);
    assert_eq!(at(&w), 10_000 * USD);
    w.publish(t, 2_000 * USD, 0).unwrap();
    assert_eq!(at(&w), 2_000 * USD);
    w.advance(1_001);
    assert_eq!(at(&w), 0, "stale data counts as no depth");
}

fn slash_ix(w: &World, reporter: &Keypair) -> anchor_lang::solana_program::instruction::Instruction {
    ix(
        drawbridge_registry::ID,
        drawbridge_registry::accounts::SlashEquivocation {
            reporter: reporter.pubkey(),
            registry: w.registry,
            treasury: pda(&[b"treasury", w.registry.as_ref()], &drawbridge_registry::ID),
            instructions: IX_SYSVAR,
        },
        drawbridge_registry::instruction::SlashEquivocation {},
    )
}

#[test]
fn two_conflicting_signatures_slash_the_stake() {
    let (mut w, t) = world();
    let a = w.args(t, 1_000 * USD, 0);
    let mut b = a;
    b.depth_e6 = 9_000 * USD;
    let (ma, mb) = (w.message(&a), w.message(&b));
    let cheat = w.attestors[0].insecure_clone();
    let reporter = w.funded();
    let treasury = pda(&[b"treasury", w.registry.as_ref()], &drawbridge_registry::ID);
    // A system account needs rent before it can receive a small transfer.
    w.svm.airdrop(&treasury, 1_000_000).unwrap();
    let before = w.lamports(&treasury);

    let ixs = [ed25519_ix(&cheat, &ma), ed25519_ix(&cheat, &mb), slash_ix(&w, &reporter)];
    w.send(&ixs, &[&reporter]).unwrap();

    let r: Registry = w.read(&w.registry);
    assert!(r.attestors[0].slashed && !r.attestors[0].active && r.attestors[0].stake == 0);
    assert_eq!(w.lamports(&treasury) - before, 1_800_000);
    expect_err(w.send(&ixs, &[&reporter]), "AlreadySlashed");
    expect_err(w.publish(t, USD, 0), "InactiveSigner");
}

#[test]
fn honest_attestors_cannot_be_slashed() {
    let (mut w, t) = world();
    let a = w.args(t, 1_000 * USD, 0);
    let mut next = a;
    next.epoch += 1;
    let (ma, mn) = (w.message(&a), w.message(&next));
    let honest = w.attestors[0].insecure_clone();
    let reporter = w.funded();

    let same = [ed25519_ix(&honest, &ma), ed25519_ix(&honest, &ma), slash_ix(&w, &reporter)];
    expect_err(w.send(&same, &[&reporter]), "NotEquivocation");
    let two_epochs = [ed25519_ix(&honest, &ma), ed25519_ix(&honest, &mn), slash_ix(&w, &reporter)];
    expect_err(w.send(&two_epochs, &[&reporter]), "NotEquivocation");

    let mut other = a;
    other.depth_e6 += 1;
    let mo = w.message(&other);
    let framed = [
        ed25519_ix(&honest, &ma),
        ed25519_ix(&w.attestors[1], &mo),
        slash_ix(&w, &reporter),
    ];
    expect_err(w.send(&framed, &[&reporter]), "DifferentSigners");
}

#[test]
fn nobody_joins_the_quorum_without_the_admin() {
    let (mut w, _) = world();
    let outsider = w.funded();
    let i = ix(
        drawbridge_registry::ID,
        drawbridge_registry::accounts::RegisterAttestor {
            admin: outsider.pubkey(),
            attestor: outsider.pubkey(),
            registry: w.registry,
            system_program: SYSTEM,
        },
        drawbridge_registry::instruction::RegisterAttestor { stake: 2_000_000 },
    );
    assert!(w.send(&[i], &[&outsider]).is_err());
    let r: Registry = w.read(&w.registry);
    assert_eq!(r.attestors.len(), 3);
}
