use anchor_lang::prelude::*;

use crate::state::{Policy, TokenStatus};

#[event]
pub struct VaultCreated {
    pub vault: Pubkey,
    pub authority: Pubkey,
    pub oracle_config: Pubkey,
}
#[event]
pub struct TokenProposed {
    pub vault: Pubkey,
    pub mint: Pubkey,
    pub eta_slot: u64,
}
#[event]
pub struct TokenListed {
    pub vault: Pubkey,
    pub mint: Pubkey,
}
#[event]
pub struct TokenRemoved {
    pub vault: Pubkey,
    pub mint: Pubkey,
}
#[event]
pub struct Deposited {
    pub vault: Pubkey,
    pub depositor: Pubkey,
    pub usdc_e6: u64,
    pub shares: u64,
    pub spot_nav_e6: u64,
}
#[event]
pub struct Traded {
    pub vault: Pubkey,
    pub mint: Pubkey,
    pub buy: bool,
    pub spent: u64,
    pub received: u64,
}
#[event]
pub struct Deleveraged {
    pub vault: Pubkey,
    pub mint: Pubkey,
    pub caller: Pubkey,
    pub sold: u64,
    pub usdc_e6: u64,
    pub bounty_e6: u64,
}
#[event]
pub struct StatusChanged {
    pub vault: Pubkey,
    pub mint: Pubkey,
    pub status: TokenStatus,
}
#[event]
pub struct PolicyProposed {
    pub vault: Pubkey,
    pub policy: Policy,
    pub eta_slot: u64,
}
#[event]
pub struct PolicyApplied {
    pub vault: Pubkey,
    pub policy: Policy,
}
#[event]
pub struct PendingCancelled {
    pub vault: Pubkey,
}
#[event]
pub struct PauseChanged {
    pub vault: Pubkey,
    pub paused: bool,
}
#[event]
pub struct RedemptionsFunded {
    pub vault: Pubkey,
    pub shares: u64,
    pub usdc_e6: u64,
    pub exit_nav_e6: u64,
    pub shortfall_e6: u64,
}
