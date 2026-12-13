//! The TypeScript engine and this crate must agree bit-for-bit.

use drawbridge_math::{self as m, message};
use serde_json::Value;

fn n(v: &Value) -> u64 {
    v.as_str().unwrap().parse().unwrap()
}
fn small(v: &Value) -> u16 {
    n(v).try_into().unwrap()
}
fn hex32(v: &Value) -> [u8; 32] {
    let s = v.as_str().unwrap();
    std::array::from_fn(|i| u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).unwrap())
}

#[test]
fn matches_the_typescript_engine() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/golden/vectors.json");
    let all: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let group = |name: &str| {
        let g = all[name].as_array().unwrap().clone();
        assert!(!g.is_empty(), "{name} has no vectors");
        g
    };

    for v in group("poolDepth") {
        assert_eq!(m::pool_depth_e6(n(&v["quote"]), small(&v["i"])), n(&v["out"]), "{v}");
    }
    for v in group("tokenDepth") {
        let pools: Vec<m::PoolIn> = v["pools"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| m::PoolIn {
                quote_e6: n(&p[0]),
                age_haircut_bps: small(&p[1]),
                type_haircut_bps: small(&p[2]),
            })
            .collect();
        assert_eq!(m::token_depth_e6(&pools, small(&v["i"]), small(&v["conc"])), n(&v["out"]), "{v}");
    }
    for v in group("concentration") {
        assert_eq!(
            m::concentration_haircut_bps(small(&v["top"]), 2000, 8000, 5000),
            small(&v["out"]),
            "{v}"
        );
    }
    for v in group("tokenCap") {
        let k = n(&v["k"]) as u32;
        assert_eq!(m::token_cap(n(&v["nav"]), n(&v["depth"]), small(&v["max"]), k), n(&v["out"]), "{v}");
    }
    for v in group("value") {
        let d = v["decimals"].as_u64().unwrap() as u8;
        assert_eq!(m::value_e6(n(&v["amount"]), n(&v["price"]), d), n(&v["out"]), "{v}");
        assert_eq!(m::amount_for_value(n(&v["usd"]), n(&v["price"]), d), n(&v["back"]), "{v}");
    }
    for v in group("exit") {
        let (spot, depth, i) = (n(&v["spot"]), n(&v["depth"]), small(&v["i"]));
        assert_eq!(m::exit_value(spot, depth, i), n(&v["out"]), "{v}");
        assert_eq!(m::impact_bps(spot, depth, i), small(&v["impact"]), "{v}");
    }
    for v in group("ramp") {
        let a: Vec<u64> = v["args"].as_array().unwrap().iter().map(n).collect();
        assert_eq!(m::effective_depth(a[0], a[1], a[2], a[3], a[4], a[5], a[6]), n(&v["out"]), "{v}");
    }
    for v in group("fill") {
        let a: Vec<u64> = v["args"].as_array().unwrap().iter().map(n).collect();
        let f = m::fill_epoch(a[0], a[1], a[2], a[3]).unwrap();
        let want: Vec<u64> = v["out"].as_array().unwrap().iter().map(n).collect();
        assert_eq!(vec![f.shares, f.usdc_e6, f.shortfall_e6], want, "{v}");
    }
    for v in group("shares") {
        let a: Vec<u64> = v["args"].as_array().unwrap().iter().map(n).collect();
        let want = (!v["out"].is_null()).then(|| n(&v["out"]));
        assert_eq!(m::shares_for_deposit(a[0], a[1], a[2]), want, "{v}");
    }
    for v in group("message") {
        let nums: Vec<u64> = v["nums"].as_array().unwrap().iter().map(n).collect();
        let s: Vec<u64> = v["small"].as_array().unwrap().iter().map(|x| x.as_u64().unwrap()).collect();
        let got = message::Snapshot {
            oracle_program: hex32(&v["program"]),
            oracle_config: hex32(&v["config"]),
            mint: hex32(&v["mint"]),
            epoch: nums[0],
            price_e12: nums[1],
            depth_e6: nums[2],
            observed_slot: nums[3],
            impact_bps: s[0] as u16,
            conc_top10_bps: s[1] as u16,
            vol_bps: s[2] as u16,
            pools_counted: s[3] as u8,
            evidence_hash: hex32(&v["hash"]),
        }
        .encode();
        let hex: String = got.iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(hex, v["out"].as_str().unwrap());
    }
}
