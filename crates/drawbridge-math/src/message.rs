//! Fixed-width, domain-separated snapshot message signed by attestors (all little-endian).
//!
//! `domain(18) | oracle_program(32) | oracle_config(32) | mint(32) | epoch(8) | price_e12(8)
//! | depth_e6(8) | impact_bps(2) | conc_top10_bps(2) | vol_bps(2) | pools(1) | observed_slot(8)
//! | evidence_hash(32)`

pub const DOMAIN: &[u8; 18] = b"DRAWBRIDGE/SNAP/v1";
pub const LEN: usize = 18 + 32 * 3 + 8 * 3 + 2 * 3 + 1 + 8 + 32;
/// Everything that identifies one measurement slot: domain, program, config, mint, epoch.
/// Two different signed messages sharing this prefix are an equivocation.
pub const KEY_LEN: usize = 18 + 32 * 3 + 8;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Snapshot {
    pub oracle_program: [u8; 32],
    pub oracle_config: [u8; 32],
    pub mint: [u8; 32],
    pub epoch: u64,
    pub price_e12: u64,
    pub depth_e6: u64,
    pub impact_bps: u16,
    pub conc_top10_bps: u16,
    pub vol_bps: u16,
    pub pools_counted: u8,
    pub observed_slot: u64,
    pub evidence_hash: [u8; 32],
}

impl Snapshot {
    pub fn encode(&self) -> [u8; LEN] {
        let mut out = [0u8; LEN];
        let mut at = 0;
        let mut put = |bytes: &[u8]| {
            out[at..at + bytes.len()].copy_from_slice(bytes);
            at += bytes.len();
        };
        put(DOMAIN);
        put(&self.oracle_program);
        put(&self.oracle_config);
        put(&self.mint);
        put(&self.epoch.to_le_bytes());
        put(&self.price_e12.to_le_bytes());
        put(&self.depth_e6.to_le_bytes());
        put(&self.impact_bps.to_le_bytes());
        put(&self.conc_top10_bps.to_le_bytes());
        put(&self.vol_bps.to_le_bytes());
        put(&[self.pools_counted]);
        put(&self.observed_slot.to_le_bytes());
        put(&self.evidence_hash);
        out
    }
}

/// True when `a` and `b` are two different statements about the same measurement slot.
pub fn is_equivocation(a: &[u8], b: &[u8]) -> bool {
    a.len() == LEN
        && b.len() == LEN
        && a.starts_with(DOMAIN)
        && a[..KEY_LEN] == b[..KEY_LEN]
        && a != b
}
