//! Attestor set, stake and equivocation slashing.
//!
//! Registration needs the admin's signature, so nobody can join the quorum unasked.
//! Slashing needs no admin: two signatures over different payloads for one measurement slot
//! are the whole proof.

use anchor_lang::prelude::*;
use anchor_lang::system_program;
use drawbridge_math::{ed25519, message};
use solana_instructions_sysvar::{load_current_index_checked, load_instruction_at_checked};

declare_id!("89bzk5ZSB6FGhJkGabYkT3ducVBf8UP1NvmdFBPDVM3");

pub const MAX_ATTESTORS: usize = 8;
pub const REPORTER_BOUNTY_BPS: u64 = 1_000;

#[program]
pub mod drawbridge_registry {
    use super::*;

    pub fn init_registry(
        ctx: Context<InitRegistry>,
        threshold: u8,
        min_stake: u64,
        cooldown_slots: u64,
    ) -> Result<()> {
        require!(
            threshold >= 1 && threshold as usize <= MAX_ATTESTORS,
            RegistryError::BadThreshold
        );
        let r = &mut ctx.accounts.registry;
        r.admin = ctx.accounts.admin.key();
        r.threshold = threshold;
        r.min_stake = min_stake;
        r.cooldown_slots = cooldown_slots;
        r.attestors = Vec::new();
        r.bump = ctx.bumps.registry;
        emit!(RegistryInitialized { registry: r.key(), admin: r.admin, threshold });
        Ok(())
    }

    pub fn register_attestor(ctx: Context<RegisterAttestor>, stake: u64) -> Result<()> {
        let key = ctx.accounts.attestor.key();
        require!(stake >= ctx.accounts.registry.min_stake, RegistryError::StakeTooLow);
        require!(
            ctx.accounts.registry.attestors.len() < MAX_ATTESTORS,
            RegistryError::RegistryFull
        );
        require!(
            ctx.accounts.registry.find(&key).is_none(),
            RegistryError::AlreadyRegistered
        );
        system_program::transfer(
            CpiContext::new(
                system_program::ID,
                system_program::Transfer {
                    from: ctx.accounts.attestor.to_account_info(),
                    to: ctx.accounts.registry.to_account_info(),
                },
            ),
            stake,
        )?;
        let since_slot = Clock::get()?.slot;
        let r = &mut ctx.accounts.registry;
        r.attestors.push(Attestor {
            key,
            stake,
            active: true,
            slashed: false,
            since_slot,
            exit_slot: 0,
        });
        emit!(AttestorRegistered { registry: r.key(), attestor: key, stake });
        Ok(())
    }

    pub fn set_threshold(ctx: Context<AdminOnly>, threshold: u8) -> Result<()> {
        require!(
            threshold >= 1 && threshold as usize <= MAX_ATTESTORS,
            RegistryError::BadThreshold
        );
        ctx.accounts.registry.threshold = threshold;
        emit!(ThresholdChanged { registry: ctx.accounts.registry.key(), threshold });
        Ok(())
    }

    /// Stops the attestor counting at once; the stake stays slashable until the cooldown ends.
    pub fn begin_deregister(ctx: Context<BeginDeregister>, attestor: Pubkey) -> Result<()> {
        let now = Clock::get()?.slot;
        let caller = ctx.accounts.caller.key();
        let r = &mut ctx.accounts.registry;
        require!(caller == r.admin || caller == attestor, RegistryError::Unauthorized);
        let cooldown = r.cooldown_slots;
        let i = r.find(&attestor).ok_or(RegistryError::UnknownAttestor)?;
        require!(r.attestors[i].active, RegistryError::NotActive);
        r.attestors[i].active = false;
        r.attestors[i].exit_slot = now.saturating_add(cooldown);
        emit!(AttestorExiting { registry: r.key(), attestor, exit_slot: r.attestors[i].exit_slot });
        Ok(())
    }

    pub fn finish_deregister(ctx: Context<FinishDeregister>) -> Result<()> {
        let now = Clock::get()?.slot;
        let key = ctx.accounts.attestor.key();
        let r = &mut ctx.accounts.registry;
        let i = r.find(&key).ok_or(RegistryError::UnknownAttestor)?;
        let a = r.attestors[i].clone();
        require!(!a.active && !a.slashed, RegistryError::NotExiting);
        require!(now >= a.exit_slot, RegistryError::CooldownRunning);
        r.attestors.remove(i);
        r.sub_lamports(a.stake)?;
        ctx.accounts.attestor.add_lamports(a.stake)?;
        emit!(AttestorRemoved { registry: r.key(), attestor: key });
        Ok(())
    }

    /// Expects the two conflicting Ed25519 verifications earlier in this transaction.
    pub fn slash_equivocation(ctx: Context<SlashEquivocation>) -> Result<()> {
        let sysvar = ctx.accounts.instructions.to_account_info();
        let current = load_current_index_checked(&sysvar)? as usize;
        let mut proofs: Vec<([u8; 32], Vec<u8>)> = Vec::with_capacity(2);
        for i in 0..current {
            let ix = load_instruction_at_checked(i, &sysvar)?;
            if ix.program_id != solana_sdk_ids::ed25519_program::ID {
                continue;
            }
            let signed = ed25519::parse(&ix.data).ok_or(RegistryError::BadSignatureInstruction)?;
            proofs.push((signed.pubkey, signed.message.to_vec()));
        }
        require!(proofs.len() == 2, RegistryError::NeedTwoProofs);
        require!(proofs[0].0 == proofs[1].0, RegistryError::DifferentSigners);
        require!(
            message::is_equivocation(&proofs[0].1, &proofs[1].1),
            RegistryError::NotEquivocation
        );

        let key = Pubkey::new_from_array(proofs[0].0);
        let r = &mut ctx.accounts.registry;
        let i = r.find(&key).ok_or(RegistryError::UnknownAttestor)?;
        let stake = r.attestors[i].stake;
        require!(stake > 0 && !r.attestors[i].slashed, RegistryError::AlreadySlashed);
        r.attestors[i].stake = 0;
        r.attestors[i].active = false;
        r.attestors[i].slashed = true;

        let bounty = stake / 10_000 * REPORTER_BOUNTY_BPS;
        r.sub_lamports(stake)?;
        ctx.accounts.reporter.add_lamports(bounty)?;
        ctx.accounts.treasury.add_lamports(stake - bounty)?;
        emit!(AttestorSlashed { registry: r.key(), attestor: key, stake, bounty });
        Ok(())
    }
}

#[account]
#[derive(InitSpace)]
pub struct Registry {
    pub admin: Pubkey,
    pub threshold: u8,
    pub min_stake: u64,
    pub cooldown_slots: u64,
    #[max_len(MAX_ATTESTORS)]
    pub attestors: Vec<Attestor>,
    pub bump: u8,
}

impl Registry {
    pub fn find(&self, key: &Pubkey) -> Option<usize> {
        self.attestors.iter().position(|a| a.key == *key)
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Debug)]
pub struct Attestor {
    pub key: Pubkey,
    pub stake: u64,
    pub active: bool,
    pub slashed: bool,
    pub since_slot: u64,
    pub exit_slot: u64,
}

#[derive(Accounts)]
pub struct InitRegistry<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        init,
        payer = admin,
        space = 8 + Registry::INIT_SPACE,
        seeds = [b"registry", admin.key().as_ref()],
        bump
    )]
    pub registry: Account<'info, Registry>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RegisterAttestor<'info> {
    pub admin: Signer<'info>,
    #[account(mut)]
    pub attestor: Signer<'info>,
    #[account(mut, has_one = admin, seeds = [b"registry", admin.key().as_ref()], bump = registry.bump)]
    pub registry: Account<'info, Registry>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AdminOnly<'info> {
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin)]
    pub registry: Account<'info, Registry>,
}

#[derive(Accounts)]
pub struct BeginDeregister<'info> {
    pub caller: Signer<'info>,
    #[account(mut)]
    pub registry: Account<'info, Registry>,
}

#[derive(Accounts)]
pub struct FinishDeregister<'info> {
    #[account(mut)]
    pub attestor: Signer<'info>,
    #[account(mut)]
    pub registry: Account<'info, Registry>,
}

#[derive(Accounts)]
pub struct SlashEquivocation<'info> {
    #[account(mut)]
    pub reporter: Signer<'info>,
    #[account(mut)]
    pub registry: Account<'info, Registry>,
    #[account(mut, seeds = [b"treasury", registry.key().as_ref()], bump)]
    pub treasury: SystemAccount<'info>,
    /// CHECK: address is pinned to the instructions sysvar.
    #[account(address = solana_sdk_ids::sysvar::instructions::ID)]
    pub instructions: UncheckedAccount<'info>,
}

#[event]
pub struct RegistryInitialized {
    pub registry: Pubkey,
    pub admin: Pubkey,
    pub threshold: u8,
}
#[event]
pub struct AttestorRegistered {
    pub registry: Pubkey,
    pub attestor: Pubkey,
    pub stake: u64,
}
#[event]
pub struct ThresholdChanged {
    pub registry: Pubkey,
    pub threshold: u8,
}
#[event]
pub struct AttestorExiting {
    pub registry: Pubkey,
    pub attestor: Pubkey,
    pub exit_slot: u64,
}
#[event]
pub struct AttestorRemoved {
    pub registry: Pubkey,
    pub attestor: Pubkey,
}
#[event]
pub struct AttestorSlashed {
    pub registry: Pubkey,
    pub attestor: Pubkey,
    pub stake: u64,
    pub bounty: u64,
}

#[error_code]
pub enum RegistryError {
    #[msg("threshold must be between 1 and 8")]
    BadThreshold,
    #[msg("stake is below the registry minimum")]
    StakeTooLow,
    #[msg("registry is full")]
    RegistryFull,
    #[msg("attestor is already registered")]
    AlreadyRegistered,
    #[msg("not authorised")]
    Unauthorized,
    #[msg("unknown attestor")]
    UnknownAttestor,
    #[msg("attestor is not active")]
    NotActive,
    #[msg("attestor is not exiting")]
    NotExiting,
    #[msg("cooldown still running")]
    CooldownRunning,
    #[msg("malformed Ed25519 instruction")]
    BadSignatureInstruction,
    #[msg("exactly two Ed25519 proofs are required")]
    NeedTwoProofs,
    #[msg("proofs are signed by different keys")]
    DifferentSigners,
    #[msg("messages do not conflict")]
    NotEquivocation,
    #[msg("attestor has nothing left to slash")]
    AlreadySlashed,
}
