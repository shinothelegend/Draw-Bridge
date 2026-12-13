//! Stores one depth measurement per mint once a quorum of registry attestors has signed it.
//!
//! Anti-manipulation: a lower depth applies immediately, a higher one ramps in linearly.
//! Staleness is judged by the consumer (`effective_depth`), so each vault sets its own limit.

use anchor_lang::prelude::*;
use drawbridge_math::{self as math, ed25519, message};
use drawbridge_registry::Registry;
use solana_instructions_sysvar::{load_current_index_checked, load_instruction_at_checked};

declare_id!("4xG5f9abFd6rZfduT2qpk8kRsqybgVXhpfZ7mSZ6sLiM");

#[program]
pub mod drawbridge_oracle {
    use super::*;

    pub fn init_config(
        ctx: Context<InitConfig>,
        ramp_slots: u64,
        max_observed_lag_slots: u64,
    ) -> Result<()> {
        require!(max_observed_lag_slots > 0, OracleError::BadParameter);
        let c = &mut ctx.accounts.config;
        c.admin = ctx.accounts.admin.key();
        c.registry = ctx.accounts.registry.key();
        c.ramp_slots = ramp_slots;
        c.max_observed_lag_slots = max_observed_lag_slots;
        c.bump = ctx.bumps.config;
        emit!(OracleConfigured { config: c.key(), registry: c.registry, ramp_slots });
        Ok(())
    }

    /// The signatures must be verified by Ed25519 instructions earlier in this transaction.
    /// Anyone may relay them; the submitter only pays.
    pub fn submit_snapshot(ctx: Context<SubmitSnapshot>, args: SnapshotArgs) -> Result<()> {
        let now = Clock::get()?.slot;
        let config = &ctx.accounts.config;
        require!(args.price_e12 > 0, OracleError::BadParameter);
        require!(args.impact_bps > 0 && args.impact_bps < 10_000, OracleError::BadParameter);
        require!(args.conc_top10_bps <= 10_000, OracleError::BadParameter);
        require!(args.observed_slot <= now, OracleError::ObservedInFuture);
        require!(
            now - args.observed_slot <= config.max_observed_lag_slots,
            OracleError::ObservationTooOld
        );
        require!(args.epoch > ctx.accounts.snapshot.epoch, OracleError::EpochNotIncreasing);

        let expected = message::Snapshot {
            oracle_program: crate::ID.to_bytes(),
            oracle_config: config.key().to_bytes(),
            mint: args.mint.to_bytes(),
            epoch: args.epoch,
            price_e12: args.price_e12,
            depth_e6: args.depth_e6,
            impact_bps: args.impact_bps,
            conc_top10_bps: args.conc_top10_bps,
            vol_bps: args.vol_bps,
            pools_counted: args.pools_counted,
            observed_slot: args.observed_slot,
            evidence_hash: args.evidence_hash,
        }
        .encode();

        let signers_bitmap = verify_quorum(
            &ctx.accounts.instructions.to_account_info(),
            &expected,
            &ctx.accounts.registry,
        )?;

        let config_key = config.key();
        let ramp_slots = config.ramp_slots;
        let bump = ctx.bumps.snapshot;
        let s = &mut ctx.accounts.snapshot;
        let current = math::ramped_depth(
            s.base_depth_e6,
            s.target_depth_e6,
            s.ramp_start_slot,
            now,
            s.ramp_slots,
        );
        let (base, target) = math::next_ramp(current, args.depth_e6);
        s.config = config_key;
        s.mint = args.mint;
        s.epoch = args.epoch;
        s.price_e12 = args.price_e12;
        s.base_depth_e6 = base;
        s.target_depth_e6 = target;
        s.ramp_start_slot = now;
        s.ramp_slots = ramp_slots;
        s.impact_bps = args.impact_bps;
        s.conc_top10_bps = args.conc_top10_bps;
        s.vol_bps = args.vol_bps;
        s.pools_counted = args.pools_counted;
        s.evidence_hash = args.evidence_hash;
        s.last_slot = now;
        s.signers_bitmap = signers_bitmap;
        s.bump = bump;

        emit!(SnapshotPublished {
            config: config_key,
            mint: args.mint,
            epoch: args.epoch,
            price_e12: args.price_e12,
            depth_e6: args.depth_e6,
            conc_top10_bps: args.conc_top10_bps,
            evidence_hash: args.evidence_hash,
            signers_bitmap,
        });
        Ok(())
    }
}

/// Every Ed25519 instruction before this one must sign exactly `expected`, each with a
/// different active attestor. Returns the bitmap of registry indices that signed.
fn verify_quorum(sysvar: &AccountInfo, expected: &[u8], registry: &Registry) -> Result<u8> {
    let current = load_current_index_checked(sysvar)? as usize;
    let mut bitmap = 0u8;
    for i in 0..current {
        let ix = load_instruction_at_checked(i, sysvar)?;
        if ix.program_id != solana_sdk_ids::ed25519_program::ID {
            continue;
        }
        let signed = ed25519::parse(&ix.data).ok_or(OracleError::BadSignatureInstruction)?;
        require!(signed.message == expected, OracleError::MessageMismatch);
        let key = Pubkey::new_from_array(signed.pubkey);
        let index = registry.find(&key).ok_or(OracleError::UnknownSigner)?;
        require!(registry.attestors[index].active, OracleError::InactiveSigner);
        let bit = 1u8 << index;
        require!(bitmap & bit == 0, OracleError::DuplicateSigner);
        bitmap |= bit;
    }
    require!(
        registry.threshold > 0 && bitmap.count_ones() >= registry.threshold as u32,
        OracleError::QuorumNotMet
    );
    Ok(bitmap)
}

#[account]
#[derive(InitSpace)]
pub struct OracleConfig {
    pub admin: Pubkey,
    pub registry: Pubkey,
    pub ramp_slots: u64,
    pub max_observed_lag_slots: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct DepthSnapshot {
    pub config: Pubkey,
    pub mint: Pubkey,
    pub epoch: u64,
    pub price_e12: u64,
    pub base_depth_e6: u64,
    pub target_depth_e6: u64,
    pub ramp_start_slot: u64,
    pub ramp_slots: u64,
    pub impact_bps: u16,
    pub conc_top10_bps: u16,
    pub vol_bps: u16,
    pub pools_counted: u8,
    pub evidence_hash: [u8; 32],
    pub last_slot: u64,
    pub signers_bitmap: u8,
    pub bump: u8,
}

impl DepthSnapshot {
    pub fn is_stale(&self, now: u64, max_age_slots: u64) -> bool {
        now.saturating_sub(self.last_slot) > max_age_slots
    }

    pub fn effective_depth(&self, now: u64, max_age_slots: u64) -> u64 {
        math::effective_depth(
            self.base_depth_e6,
            self.target_depth_e6,
            self.ramp_start_slot,
            self.last_slot,
            now,
            self.ramp_slots,
            max_age_slots,
        )
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct SnapshotArgs {
    pub mint: Pubkey,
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

#[derive(Accounts)]
pub struct InitConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(has_one = admin)]
    pub registry: Account<'info, Registry>,
    #[account(
        init,
        payer = admin,
        space = 8 + OracleConfig::INIT_SPACE,
        seeds = [b"config", admin.key().as_ref()],
        bump
    )]
    pub config: Account<'info, OracleConfig>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(args: SnapshotArgs)]
pub struct SubmitSnapshot<'info> {
    #[account(mut)]
    pub submitter: Signer<'info>,
    #[account(has_one = registry)]
    pub config: Account<'info, OracleConfig>,
    pub registry: Account<'info, Registry>,
    #[account(
        init_if_needed,
        payer = submitter,
        space = 8 + DepthSnapshot::INIT_SPACE,
        seeds = [b"snap", config.key().as_ref(), args.mint.as_ref()],
        bump
    )]
    pub snapshot: Account<'info, DepthSnapshot>,
    /// CHECK: address is pinned to the instructions sysvar.
    #[account(address = solana_sdk_ids::sysvar::instructions::ID)]
    pub instructions: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[event]
pub struct OracleConfigured {
    pub config: Pubkey,
    pub registry: Pubkey,
    pub ramp_slots: u64,
}

#[event]
pub struct SnapshotPublished {
    pub config: Pubkey,
    pub mint: Pubkey,
    pub epoch: u64,
    pub price_e12: u64,
    pub depth_e6: u64,
    pub conc_top10_bps: u16,
    pub evidence_hash: [u8; 32],
    pub signers_bitmap: u8,
}

#[error_code]
pub enum OracleError {
    #[msg("parameter out of range")]
    BadParameter,
    #[msg("observed slot is in the future")]
    ObservedInFuture,
    #[msg("observation is too old")]
    ObservationTooOld,
    #[msg("epoch must increase")]
    EpochNotIncreasing,
    #[msg("malformed Ed25519 instruction")]
    BadSignatureInstruction,
    #[msg("signed message does not match the submitted values")]
    MessageMismatch,
    #[msg("signer is not a registered attestor")]
    UnknownSigner,
    #[msg("signer is not active")]
    InactiveSigner,
    #[msg("the same attestor signed twice")]
    DuplicateSigner,
    #[msg("not enough attestor signatures")]
    QuorumNotMet,
}
