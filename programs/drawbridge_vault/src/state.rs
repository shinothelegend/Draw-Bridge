use anchor_lang::prelude::*;
use drawbridge_math::{self as math, Status, StatusIn};
use drawbridge_oracle::DepthSnapshot;

use crate::error::VaultError;

pub const MAX_POSITIONS: usize = 8;
/// One permissionless sale per position per window, so the per-call size limit cannot be
/// bypassed by repeating the instruction.
pub const DELEVERAGE_COOLDOWN_SLOTS: u64 = 25;
/// Smallest permitted deleverage chunk when measured depth is near zero: $1.
pub const MIN_CHUNK_E6: u64 = 1_000_000;

#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Policy {
    pub max_nav_bps_per_token: u16,
    pub depth_k_bps: u32,
    pub max_longtail_bps: u16,
    pub min_buffer_bps: u16,
    pub conc_veto_bps: u16,
    pub max_slippage_bps: u16,
    pub deleverage_bounty_bps: u16,
    pub max_age_slots: u64,
    pub timelock_slots: u64,
    pub max_tvl_e6: u64,
}

impl Policy {
    pub fn validate(&self) -> Result<()> {
        let ok = self.max_nav_bps_per_token <= 10_000
            && self.depth_k_bps <= 1_000_000
            && self.max_longtail_bps <= 10_000
            && self.min_buffer_bps <= 10_000
            && self.conc_veto_bps <= 10_000
            && self.max_slippage_bps <= 2_000
            && self.deleverage_bounty_bps <= 100
            && self.max_age_slots > 0
            && self.max_tvl_e6 > 0;
        require!(ok, VaultError::BadPolicy);
        Ok(())
    }

    /// True when no field gives the manager more room than before.
    pub fn is_tighter_or_equal(&self, old: &Policy) -> bool {
        self.max_nav_bps_per_token <= old.max_nav_bps_per_token
            && self.depth_k_bps <= old.depth_k_bps
            && self.max_longtail_bps <= old.max_longtail_bps
            && self.min_buffer_bps >= old.min_buffer_bps
            && self.conc_veto_bps <= old.conc_veto_bps
            && self.max_slippage_bps <= old.max_slippage_bps
            && self.deleverage_bounty_bps <= old.deleverage_bounty_bps
            && self.max_age_slots <= old.max_age_slots
            && self.timelock_slots >= old.timelock_slots
            && self.max_tvl_e6 <= old.max_tvl_e6
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, Debug, PartialEq, Eq)]
pub enum TokenStatus {
    Open,
    Capped,
    Raised,
    Sealed,
}

impl From<Status> for TokenStatus {
    fn from(s: Status) -> Self {
        match s {
            Status::Open => TokenStatus::Open,
            Status::Capped => TokenStatus::Capped,
            Status::Raised => TokenStatus::Raised,
            Status::Sealed => TokenStatus::Sealed,
        }
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, Debug)]
pub struct Position {
    pub mint: Pubkey,
    pub snapshot: Pubkey,
    pub decimals: u8,
    pub amount: u64,
    pub status: TokenStatus,
    pub last_deleverage_slot: u64,
}

#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, Debug)]
pub struct PendingToken {
    pub mint: Pubkey,
    pub eta_slot: u64,
}

#[account]
#[derive(InitSpace)]
pub struct Vault {
    pub authority: Pubkey,
    pub guardian: Pubkey,
    pub oracle_config: Pubkey,
    pub usdc_mint: Pubkey,
    pub shares_mint: Pubkey,
    pub seed: u64,
    pub policy: Policy,
    pub pending_policy: Option<Policy>,
    pub pending_policy_eta: u64,
    pub pending_token: Option<PendingToken>,
    /// USDC the vault accounts for. Unsolicited transfers into the token account are ignored.
    pub buffer_e6: u64,
    /// Redemption value left unpaid at the last settlement.
    pub shortfall_e6: u64,
    pub paused: bool,
    #[max_len(MAX_POSITIONS)]
    pub positions: Vec<Position>,
    pub bump: u8,
}

impl Vault {
    pub fn position_index(&self, mint: &Pubkey) -> Result<usize> {
        self.positions
            .iter()
            .position(|p| p.mint == *mint)
            .ok_or_else(|| VaultError::UnknownToken.into())
    }
}

#[derive(Clone, Copy)]
pub struct Mark {
    pub spot_e6: u64,
    pub depth_e6: u64,
    pub price_e12: u64,
    pub conc_top10_bps: u16,
    pub impact_bps: u16,
    pub stale: bool,
}

pub struct Valuation {
    pub marks: Vec<Mark>,
    pub spot_nav_e6: u64,
    pub exit_nav_e6: u64,
    pub positions_spot_e6: u64,
}

impl Valuation {
    /// `snapshots` must be the position snapshot accounts, in position order.
    pub fn load(vault: &Vault, snapshots: &[AccountInfo], now: u64) -> Result<Valuation> {
        require!(
            snapshots.len() == vault.positions.len(),
            VaultError::SnapshotMismatch
        );
        let mut marks = Vec::with_capacity(vault.positions.len());
        let (mut spot_nav, mut exit_nav, mut spot_sum) = (vault.buffer_e6, vault.buffer_e6, 0u64);
        for (p, info) in vault.positions.iter().zip(snapshots) {
            require_keys_eq!(*info.key, p.snapshot, VaultError::SnapshotMismatch);
            require_keys_eq!(*info.owner, drawbridge_oracle::ID, VaultError::SnapshotMismatch);
            let data = info.try_borrow_data()?;
            let s = DepthSnapshot::try_deserialize(&mut &data[..])?;
            require_keys_eq!(s.mint, p.mint, VaultError::SnapshotMismatch);
            let stale = s.is_stale(now, vault.policy.max_age_slots);
            let depth_e6 = s.effective_depth(now, vault.policy.max_age_slots);
            let spot_e6 = math::value_e6(p.amount, s.price_e12, p.decimals);
            let exit_e6 = math::exit_value(spot_e6, depth_e6, s.impact_bps);
            spot_nav = spot_nav.checked_add(spot_e6).ok_or(VaultError::MathOverflow)?;
            exit_nav = exit_nav.checked_add(exit_e6).ok_or(VaultError::MathOverflow)?;
            spot_sum = spot_sum.checked_add(spot_e6).ok_or(VaultError::MathOverflow)?;
            marks.push(Mark {
                spot_e6,
                depth_e6,
                price_e12: s.price_e12,
                conc_top10_bps: s.conc_top10_bps,
                impact_bps: s.impact_bps,
                stale,
            });
        }
        Ok(Valuation {
            marks,
            spot_nav_e6: spot_nav,
            exit_nav_e6: exit_nav,
            positions_spot_e6: spot_sum,
        })
    }

    /// NAV is only meaningful when every held token has a fresh price.
    pub fn require_fresh(&self, vault: &Vault) -> Result<()> {
        for (p, m) in vault.positions.iter().zip(&self.marks) {
            require!(p.amount == 0 || !m.stale, VaultError::StaleSnapshot);
        }
        Ok(())
    }

    pub fn cap_e6(&self, policy: &Policy, i: usize) -> u64 {
        math::token_cap(
            self.spot_nav_e6,
            self.marks[i].depth_e6,
            policy.max_nav_bps_per_token,
            policy.depth_k_bps,
        )
    }

    pub fn status(&self, vault: &Vault, i: usize) -> TokenStatus {
        let m = &self.marks[i];
        math::derive_status(StatusIn {
            paused: vault.paused,
            stale: m.stale,
            depth_e6: m.depth_e6,
            conc_top10_bps: m.conc_top10_bps,
            conc_veto_bps: vault.policy.conc_veto_bps,
            position_e6: m.spot_e6,
            cap_e6: self.cap_e6(&vault.policy, i),
        })
        .into()
    }
}
