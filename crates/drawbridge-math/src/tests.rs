use super::*;
use proptest::prelude::*;

use crate::ed25519;

#[test]
fn pool_depth_matches_closed_form() {
    // $98,000 quote side at 2% impact: 98_000 * 0.02 / 0.98 = $2,000
    assert_eq!(pool_depth_e6(98_000_000_000, 200), 2_000_000_000);
    assert_eq!(pool_depth_e6(1_000_000, 10_000), 0);
}

#[test]
fn selling_exactly_the_depth_costs_the_quoted_impact() {
    let depth = pool_depth_e6(98_000_000_000, 200);
    assert_eq!(impact_bps(depth, depth, 200), 200);
    assert_eq!(exit_value(depth, depth, 200), depth * 98 / 100);
}

#[test]
fn concentration_haircut_is_bounded_and_monotonic() {
    let h = |t| concentration_haircut_bps(t, 2000, 8000, 5000);
    assert_eq!(h(0), 10_000);
    assert_eq!(h(2000), 10_000);
    assert_eq!(h(5000), 7500);
    assert_eq!(h(8000), 5000);
    assert_eq!(h(10_000), 5000);
}

#[test]
fn low_priced_tokens_keep_precision() {
    // 5 decimals, $0.00002345 per token, 1,000,000 tokens = $23.45
    assert_eq!(value_e6(1_000_000 * 100_000, 23_450_000, 5), 23_450_000);
}

#[test]
fn stale_depth_is_zero_and_increases_ramp() {
    assert_eq!(effective_depth(100, 100, 0, 0, 11, 10, 10), 0);
    assert_eq!(effective_depth(100, 200, 0, 5, 5, 10, 100), 150);
    assert_eq!(effective_depth(100, 200, 0, 10, 50, 10, 100), 200);
    assert_eq!(next_ramp(150, 90), (90, 90));
    assert_eq!(next_ramp(150, 300), (150, 300));
}

#[test]
fn equivocation_needs_same_slot_and_different_payload() {
    let a = message::Snapshot {
        oracle_program: [1; 32],
        oracle_config: [2; 32],
        mint: [3; 32],
        epoch: 7,
        price_e12: 10,
        depth_e6: 20,
        impact_bps: 200,
        conc_top10_bps: 100,
        vol_bps: 5,
        pools_counted: 2,
        observed_slot: 99,
        evidence_hash: [4; 32],
    };
    let mut b = a;
    assert!(!message::is_equivocation(&a.encode(), &b.encode()));
    b.depth_e6 = 21;
    assert!(message::is_equivocation(&a.encode(), &b.encode()));
    b.epoch = 8;
    assert!(!message::is_equivocation(&a.encode(), &b.encode()));
}

proptest! {
    #[test]
    fn exit_value_never_exceeds_spot(s in any::<u64>(), d in any::<u64>(), i in 1u16..10_000) {
        prop_assert!(exit_value(s, d, i) <= s);
    }

    #[test]
    fn exit_value_grows_with_depth(s in 0u64..1u64<<50, d in 0u64..1u64<<50, x in 0u64..1u64<<30) {
        prop_assert!(exit_value(s, d, 200) <= exit_value(s, d + x, 200));
    }

    #[test]
    fn cap_respects_both_limits(nav in any::<u64>(), d in any::<u64>(), m in 0u16..=10_000, k in 0u32..100_000) {
        let c = token_cap(nav, d, m, k) as u128;
        prop_assert!(c <= nav as u128 * m as u128 / BPS);
        prop_assert!(c <= d as u128 * k as u128 / BPS);
    }

    #[test]
    fn epoch_fill_conserves_value(
        supply in 1u64..1u64<<48,
        req_bps in 0u64..=10_000,
        nav in 0u64..1u64<<48,
        available in 0u64..1u64<<48,
    ) {
        let requested = (supply as u128 * req_bps as u128 / 10_000) as u64;
        let f = fill_epoch(requested, supply, nav, available).unwrap();
        prop_assert!(f.usdc_e6 <= available);
        prop_assert!(f.shares <= requested);
        // Holders who stay never get a lower exit value per share.
        let left_nav = (nav - f.usdc_e6) as u128;
        let left_supply = (supply - f.shares) as u128;
        prop_assert!(left_nav * supply as u128 >= nav as u128 * left_supply);
    }

    #[test]
    fn tickets_never_overdraw_an_epoch(
        tickets in prop::collection::vec(1u64..1u64<<40, 1..20),
        fill_bps in 0u64..=10_000,
        usdc in 0u64..1u64<<45,
    ) {
        let requested: u64 = tickets.iter().sum();
        let filled = (requested as u128 * fill_bps as u128 / 10_000) as u64;
        let (mut consumed, mut paid, mut remaining) = (0u128, 0u128, 0u128);
        for t in &tickets {
            let (c, u) = ticket_share(*t, requested, filled, usdc).unwrap();
            consumed += c as u128;
            paid += u as u128;
            remaining += (*t - c) as u128;
        }
        prop_assert!(paid <= usdc as u128);
        prop_assert!(consumed >= filled as u128);
        // What tickets roll forward never exceeds what the next epoch counts.
        prop_assert!(remaining <= (requested - filled) as u128);
    }

    #[test]
    fn splitting_a_ticket_never_pays_more(
        a in 1u64..1u64<<40, b in 1u64..1u64<<40, fill_bps in 0u64..=10_000, usdc in 0u64..1u64<<45,
    ) {
        let requested = a + b;
        let filled = (requested as u128 * fill_bps as u128 / 10_000) as u64;
        let whole = ticket_share(a + b, requested, filled, usdc).unwrap().1;
        let split = ticket_share(a, requested, filled, usdc).unwrap().1
            + ticket_share(b, requested, filled, usdc).unwrap().1;
        prop_assert!(split <= whole);
    }
}

/// Instruction data laid out as the precompile expects: header, key, signature, message.
fn ed25519_data(message: &[u8]) -> Vec<u8> {
    let (pk, sig, msg) = (16u16, 48u16, 112u16);
    let mut d = vec![1, 0];
    for v in [sig, u16::MAX, pk, u16::MAX, msg, message.len() as u16, u16::MAX] {
        d.extend_from_slice(&v.to_le_bytes());
    }
    d.extend_from_slice(&[7; 32]);
    d.extend_from_slice(&[9; 64]);
    d.extend_from_slice(message);
    d
}

#[test]
fn signature_data_must_be_whole_single_and_self_contained() {
    let good = ed25519_data(b"snapshot");
    let parsed = ed25519::parse(&good).unwrap();
    assert_eq!(parsed.pubkey, [7; 32]);
    assert_eq!(parsed.message, b"snapshot");

    for len in 0..good.len() {
        assert!(ed25519::parse(&good[..len]).is_none(), "accepted {len} bytes");
    }
    for count in [0, 2] {
        let mut d = good.clone();
        d[0] = count;
        assert!(ed25519::parse(&d).is_none());
    }
    // Any index pointing at another instruction, and any offset past the end.
    for at in [4, 8, 14] {
        let mut d = good.clone();
        d[at..at + 2].copy_from_slice(&0u16.to_le_bytes());
        assert!(ed25519::parse(&d).is_none());
    }
    for at in [2, 6, 10, 12] {
        let mut d = good.clone();
        d[at..at + 2].copy_from_slice(&u16::MAX.to_le_bytes());
        assert!(ed25519::parse(&d).is_none());
    }
}
