//! Treasury vault whose risk limits are enforced here rather than left to the manager.
//!
//! Money math uses internal accounting (`buffer_e6`, `Position::amount`), so donations into
//! the token accounts cannot move the share price. Instructions that need a valuation take
//! the position snapshot accounts as remaining accounts, in position order.

use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Mint, MintTo, Token, TokenAccount, Transfer};
use devnet_cpmm::program::DevnetCpmm;
use drawbridge_math as math;
use drawbridge_oracle::{DepthSnapshot, OracleConfig};

pub mod error;
pub mod events;
pub mod state;

use error::VaultError;
use events::*;
pub use state::*;

declare_id!("8XfAut45fxcKDTaX47r7rsCkHciaf3XGKgi1XAgpEwJi");

/// Only this program's per-vault PDA may draw redemption funds.
pub const EXIT_QUEUE_ID: Pubkey = pubkey!("5fBtWyYMWdK27QQMavsgh5iojEsAiqXsqyRCKaCaxEkj");

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct FillResult {
    pub shares: u64,
    pub usdc_e6: u64,
    pub exit_nav_e6: u64,
    pub supply: u64,
}

#[program]
pub mod drawbridge_vault {
    use super::*;

    pub fn create_vault(
        ctx: Context<CreateVault>,
        seed: u64,
        policy: Policy,
        guardian: Pubkey,
    ) -> Result<()> {
        policy.validate()?;
        require!(ctx.accounts.usdc_mint.decimals == 6, VaultError::BadPolicy);
        let v = &mut ctx.accounts.vault;
        v.authority = ctx.accounts.authority.key();
        v.guardian = guardian;
        v.oracle_config = ctx.accounts.oracle_config.key();
        v.usdc_mint = ctx.accounts.usdc_mint.key();
        v.shares_mint = ctx.accounts.shares_mint.key();
        v.seed = seed;
        v.policy = policy;
        v.pending_policy = None;
        v.pending_policy_eta = 0;
        v.pending_token = None;
        v.buffer_e6 = 0;
        v.shortfall_e6 = 0;
        v.paused = false;
        v.positions = Vec::new();
        v.bump = ctx.bumps.vault;
        emit!(VaultCreated {
            vault: v.key(),
            authority: v.authority,
            oracle_config: v.oracle_config
        });
        Ok(())
    }

    /// Listing a token widens what the manager may do, so it waits for the timelock once
    /// anyone else's money is in the vault.
    pub fn propose_token(ctx: Context<ProposeToken>, mint: Pubkey) -> Result<()> {
        let now = Clock::get()?.slot;
        let empty = ctx.accounts.shares_mint.supply == 0;
        let v = &mut ctx.accounts.vault;
        require!(mint != v.usdc_mint, VaultError::AlreadyListed);
        require!(v.position_index(&mint).is_err(), VaultError::AlreadyListed);
        let eta_slot = if empty { now } else { now.saturating_add(v.policy.timelock_slots) };
        v.pending_token = Some(PendingToken { mint, eta_slot });
        emit!(TokenProposed { vault: v.key(), mint, eta_slot });
        Ok(())
    }

    pub fn apply_token(ctx: Context<ApplyToken>) -> Result<()> {
        let now = Clock::get()?.slot;
        let mint = ctx.accounts.token_mint.key();
        let snapshot_key = ctx.accounts.snapshot.key();
        let s = &ctx.accounts.snapshot;
        let v = &mut ctx.accounts.vault;
        let pending = v.pending_token.ok_or(VaultError::NothingPending)?;
        require_keys_eq!(pending.mint, mint, VaultError::NothingPending);
        require!(now >= pending.eta_slot, VaultError::TimelockRunning);
        require!(v.positions.len() < MAX_POSITIONS, VaultError::TooManyTokens);
        require!(v.position_index(&mint).is_err(), VaultError::AlreadyListed);
        require_keys_eq!(s.config, v.oracle_config, VaultError::SnapshotMismatch);
        require_keys_eq!(s.mint, mint, VaultError::SnapshotMismatch);
        require!(!s.is_stale(now, v.policy.max_age_slots), VaultError::StaleSnapshot);
        require!(s.conc_top10_bps <= v.policy.conc_veto_bps, VaultError::ConcentrationVeto);
        require!(s.target_depth_e6 > 0, VaultError::NoDepth);
        v.pending_token = None;
        v.positions.push(Position {
            mint,
            snapshot: snapshot_key,
            decimals: ctx.accounts.token_mint.decimals,
            amount: 0,
            status: TokenStatus::Sealed,
            last_deleverage_slot: 0,
        });
        emit!(TokenListed { vault: v.key(), mint });
        Ok(())
    }

    /// Narrowing the universe is immediate, but only for an empty position.
    pub fn remove_token(ctx: Context<AuthorityOnly>, mint: Pubkey) -> Result<()> {
        let v = &mut ctx.accounts.vault;
        let i = v.position_index(&mint)?;
        require!(v.positions[i].amount == 0, VaultError::PositionNotEmpty);
        v.positions.remove(i);
        emit!(TokenRemoved { vault: v.key(), mint });
        Ok(())
    }

    /// Shares are minted at spot NAV.
    pub fn deposit<'info>(ctx: Context<'info, Deposit<'info>>, amount_e6: u64) -> Result<()> {
        require!(amount_e6 > 0, VaultError::ZeroAmount);
        require!(!ctx.accounts.vault.paused, VaultError::Paused);
        let now = Clock::get()?.slot;
        let val = Valuation::load(&ctx.accounts.vault, ctx.remaining_accounts, now)?;
        val.require_fresh(&ctx.accounts.vault)?;
        let nav = val.spot_nav_e6;
        require!(
            nav.checked_add(amount_e6).ok_or(VaultError::MathOverflow)?
                <= ctx.accounts.vault.policy.max_tvl_e6,
            VaultError::TvlCap
        );
        let shares = math::shares_for_deposit(amount_e6, ctx.accounts.shares_mint.supply, nav)
            .ok_or(VaultError::MathOverflow)?;
        require!(shares > 0, VaultError::ZeroAmount);

        token::transfer(
            CpiContext::new(
                Token::id(),
                Transfer {
                    from: ctx.accounts.depositor_usdc.to_account_info(),
                    to: ctx.accounts.vault_usdc.to_account_info(),
                    authority: ctx.accounts.depositor.to_account_info(),
                },
            ),
            amount_e6,
        )?;
        let v = &ctx.accounts.vault;
        let seed = v.seed.to_le_bytes();
        let seeds: &[&[u8]] = &[b"vault", v.authority.as_ref(), &seed, &[v.bump]];
        token::mint_to(
            CpiContext::new_with_signer(
                Token::id(),
                MintTo {
                    mint: ctx.accounts.shares_mint.to_account_info(),
                    to: ctx.accounts.depositor_shares.to_account_info(),
                    authority: ctx.accounts.vault.to_account_info(),
                },
                &[seeds],
            ),
            shares,
        )?;
        let v = &mut ctx.accounts.vault;
        v.buffer_e6 = v.buffer_e6.checked_add(amount_e6).ok_or(VaultError::MathOverflow)?;
        emit!(Deposited {
            vault: v.key(),
            depositor: ctx.accounts.depositor.key(),
            usdc_e6: amount_e6,
            shares,
            spot_nav_e6: nav,
        });
        Ok(())
    }

    /// One manager trade. Buys must leave every limit satisfied; sells only need a fair price.
    pub fn rebalance<'info>(
        ctx: Context<'info, Rebalance<'info>>,
        buy: bool,
        amount_in: u64,
        min_out: u64,
    ) -> Result<()> {
        require!(amount_in > 0, VaultError::ZeroAmount);
        require!(!ctx.accounts.trade.vault.paused, VaultError::Paused);
        let now = Clock::get()?.slot;
        let mint = ctx.accounts.trade.token_mint.key();
        let i = ctx.accounts.trade.vault.position_index(&mint)?;
        let before = Valuation::load(&ctx.accounts.trade.vault, ctx.remaining_accounts, now)?;
        let position = ctx.accounts.trade.vault.positions[i];
        let mark = before.marks[i];
        let slippage = ctx.accounts.trade.vault.policy.max_slippage_bps;

        let floor = if buy {
            before.require_fresh(&ctx.accounts.trade.vault)?;
            require!(!mark.stale, VaultError::StaleSnapshot);
            let status = before.status(&ctx.accounts.trade.vault, i);
            require!(
                matches!(status, TokenStatus::Open | TokenStatus::Capped),
                VaultError::BuyBlocked
            );
            require!(amount_in <= ctx.accounts.trade.vault.buffer_e6, VaultError::Insufficient);
            math::min_token_out(amount_in, mark.price_e12, position.decimals, slippage)
        } else {
            // Reduce-only trades stay available on stale data, bounded by the last attested price.
            require!(amount_in <= position.amount, VaultError::Insufficient);
            math::min_usdc_out(amount_in, mark.price_e12, position.decimals, slippage)
        };

        let (spent, received) = ctx.accounts.trade.swap(amount_in, floor.max(min_out), !buy)?;

        let v = &mut ctx.accounts.trade.vault;
        if buy {
            v.buffer_e6 = v.buffer_e6.checked_sub(spent).ok_or(VaultError::Insufficient)?;
            v.positions[i].amount = v.positions[i]
                .amount
                .checked_add(received)
                .ok_or(VaultError::MathOverflow)?;
        } else {
            v.positions[i].amount = v.positions[i]
                .amount
                .checked_sub(spent)
                .ok_or(VaultError::Insufficient)?;
            v.buffer_e6 = v.buffer_e6.checked_add(received).ok_or(VaultError::MathOverflow)?;
        }

        let after = Valuation::load(v, ctx.remaining_accounts, now)?;
        if buy {
            let nav = after.spot_nav_e6;
            require!(after.marks[i].spot_e6 <= after.cap_e6(&v.policy, i), VaultError::CapExceeded);
            require!(
                after.positions_spot_e6 as u128 * 10_000
                    <= nav as u128 * v.policy.max_longtail_bps as u128,
                VaultError::LongtailExceeded
            );
            require!(
                v.buffer_e6 as u128 * 10_000 >= nav as u128 * v.policy.min_buffer_bps as u128,
                VaultError::BufferFloor
            );
        }
        refresh_statuses(v, &after);
        emit!(Traded { vault: v.key(), mint, buy, spent, received });
        Ok(())
    }

    /// Anyone may sell a `Raised` position down (or raise cash for unpaid redemptions) and
    /// keep the bounty. The price floor comes from the attestation, never from the caller.
    pub fn deleverage<'info>(
        ctx: Context<'info, Deleverage<'info>>,
        amount_in: u64,
    ) -> Result<()> {
        require!(amount_in > 0, VaultError::ZeroAmount);
        require!(!ctx.accounts.trade.vault.paused, VaultError::Paused);
        let now = Clock::get()?.slot;
        let mint = ctx.accounts.trade.token_mint.key();
        let i = ctx.accounts.trade.vault.position_index(&mint)?;
        let val = Valuation::load(&ctx.accounts.trade.vault, ctx.remaining_accounts, now)?;
        val.require_fresh(&ctx.accounts.trade.vault)?;

        let v = &ctx.accounts.trade.vault;
        let position = v.positions[i];
        let mark = val.marks[i];
        require!(!mark.stale, VaultError::StaleSnapshot);
        require!(amount_in <= position.amount, VaultError::Insufficient);
        require!(
            position.last_deleverage_slot == 0
                || now >= position.last_deleverage_slot.saturating_add(DELEVERAGE_COOLDOWN_SLOTS),
            VaultError::Cooldown
        );

        let mut allowed = if mark.conc_top10_bps > v.policy.conc_veto_bps {
            mark.spot_e6
        } else {
            mark.spot_e6.saturating_sub(val.cap_e6(&v.policy, i))
        };
        if v.shortfall_e6 > 0 {
            let keep = 10_000u64 - v.policy.max_slippage_bps as u64;
            let gross = math::mul_div(v.shortfall_e6, 10_000, keep).ok_or(VaultError::MathOverflow)?;
            allowed = allowed.max(gross.min(mark.spot_e6));
        }
        require!(allowed > 0, VaultError::NothingToDeleverage);
        let limit = allowed.min(mark.depth_e6.max(MIN_CHUNK_E6));
        require!(
            math::value_e6(amount_in, mark.price_e12, position.decimals) <= limit,
            VaultError::ChunkTooLarge
        );

        let floor = math::min_usdc_out(
            amount_in,
            mark.price_e12,
            position.decimals,
            v.policy.max_slippage_bps,
        );
        let bounty_bps = v.policy.deleverage_bounty_bps as u64;
        let (spent, received) = ctx.accounts.trade.swap(amount_in, floor, true)?;
        let bounty = math::mul_div(received, bounty_bps, 10_000).ok_or(VaultError::MathOverflow)?;

        if bounty > 0 {
            let v = &ctx.accounts.trade.vault;
            let seed = v.seed.to_le_bytes();
            let seeds: &[&[u8]] = &[b"vault", v.authority.as_ref(), &seed, &[v.bump]];
            token::transfer(
                CpiContext::new_with_signer(
                    Token::id(),
                    Transfer {
                        from: ctx.accounts.trade.vault_usdc.to_account_info(),
                        to: ctx.accounts.caller_usdc.to_account_info(),
                        authority: ctx.accounts.trade.vault.to_account_info(),
                    },
                    &[seeds],
                ),
                bounty,
            )?;
        }

        let kept = received - bounty;
        let v = &mut ctx.accounts.trade.vault;
        v.positions[i].amount = v.positions[i]
            .amount
            .checked_sub(spent)
            .ok_or(VaultError::Insufficient)?;
        v.positions[i].last_deleverage_slot = now;
        v.buffer_e6 = v.buffer_e6.checked_add(kept).ok_or(VaultError::MathOverflow)?;
        v.shortfall_e6 = v.shortfall_e6.saturating_sub(kept);
        let after = Valuation::load(v, ctx.remaining_accounts, now)?;
        refresh_statuses(v, &after);
        emit!(Deleveraged {
            vault: v.key(),
            mint,
            caller: ctx.accounts.caller.key(),
            sold: spent,
            usdc_e6: received,
            bounty_e6: bounty,
        });
        Ok(())
    }

    /// Tightening applies at once. Anything looser waits out the timelock.
    pub fn propose_policy(ctx: Context<ProposePolicy>, policy: Policy) -> Result<()> {
        policy.validate()?;
        let now = Clock::get()?.slot;
        let empty = ctx.accounts.shares_mint.supply == 0;
        let v = &mut ctx.accounts.vault;
        if empty || policy.is_tighter_or_equal(&v.policy) {
            v.policy = policy;
            v.pending_policy = None;
            v.pending_policy_eta = 0;
            emit!(PolicyApplied { vault: v.key(), policy });
        } else {
            v.pending_policy = Some(policy);
            v.pending_policy_eta = now.saturating_add(v.policy.timelock_slots);
            emit!(PolicyProposed { vault: v.key(), policy, eta_slot: v.pending_policy_eta });
        }
        Ok(())
    }

    pub fn apply_policy(ctx: Context<AuthorityOnly>) -> Result<()> {
        let now = Clock::get()?.slot;
        let v = &mut ctx.accounts.vault;
        let policy = v.pending_policy.ok_or(VaultError::NothingPending)?;
        require!(now >= v.pending_policy_eta, VaultError::TimelockRunning);
        v.policy = policy;
        v.pending_policy = None;
        v.pending_policy_eta = 0;
        emit!(PolicyApplied { vault: v.key(), policy });
        Ok(())
    }

    pub fn cancel_pending(ctx: Context<AuthorityOrGuardian>) -> Result<()> {
        let v = &mut ctx.accounts.vault;
        v.pending_policy = None;
        v.pending_policy_eta = 0;
        v.pending_token = None;
        emit!(PendingCancelled { vault: v.key() });
        Ok(())
    }

    /// Authority or guardian may pause; only the guardian may resume.
    pub fn set_pause(ctx: Context<AuthorityOrGuardian>, paused: bool) -> Result<()> {
        let signer = ctx.accounts.signer.key();
        let v = &mut ctx.accounts.vault;
        require!(paused || signer == v.guardian, VaultError::Unauthorized);
        v.paused = paused;
        emit!(PauseChanged { vault: v.key(), paused });
        Ok(())
    }

    /// Permissionless: re-derive every token status so changes are recorded on chain.
    pub fn poke<'info>(ctx: Context<'info, Poke<'info>>) -> Result<()> {
        let now = Clock::get()?.slot;
        let val = Valuation::load(&ctx.accounts.vault, ctx.remaining_accounts, now)?;
        refresh_statuses(&mut ctx.accounts.vault, &val);
        Ok(())
    }

    /// Called by the exit queue at settlement. Prices the batch at Exit-NAV, keeps the USDC
    /// floor, and pays at most what the floor leaves free.
    pub fn redeem_fill<'info>(
        ctx: Context<'info, RedeemFill<'info>>,
        shares_requested: u64,
    ) -> Result<FillResult> {
        require!(!ctx.accounts.vault.paused, VaultError::Paused);
        let now = Clock::get()?.slot;
        let val = Valuation::load(&ctx.accounts.vault, ctx.remaining_accounts, now)?;
        val.require_fresh(&ctx.accounts.vault)?;
        let v = &ctx.accounts.vault;
        let supply = ctx.accounts.shares_mint.supply;
        // With no positions left there is nothing for a floor to protect.
        let floor = if v.positions.iter().any(|p| p.amount > 0) {
            math::mul_div(val.spot_nav_e6, v.policy.min_buffer_bps as u64, 10_000)
                .ok_or(VaultError::MathOverflow)?
        } else {
            0
        };
        let available = v.buffer_e6.saturating_sub(floor);
        let fill = math::fill_epoch(shares_requested, supply, val.exit_nav_e6, available)
            .ok_or(VaultError::MathOverflow)?;

        if fill.usdc_e6 > 0 {
            let seed = v.seed.to_le_bytes();
            let seeds: &[&[u8]] = &[b"vault", v.authority.as_ref(), &seed, &[v.bump]];
            token::transfer(
                CpiContext::new_with_signer(
                    Token::id(),
                    Transfer {
                        from: ctx.accounts.vault_usdc.to_account_info(),
                        to: ctx.accounts.queue_usdc.to_account_info(),
                        authority: ctx.accounts.vault.to_account_info(),
                    },
                    &[seeds],
                ),
                fill.usdc_e6,
            )?;
        }
        let v = &mut ctx.accounts.vault;
        v.buffer_e6 = v.buffer_e6.checked_sub(fill.usdc_e6).ok_or(VaultError::Insufficient)?;
        v.shortfall_e6 = fill.shortfall_e6;
        emit!(RedemptionsFunded {
            vault: v.key(),
            shares: fill.shares,
            usdc_e6: fill.usdc_e6,
            exit_nav_e6: val.exit_nav_e6,
            shortfall_e6: fill.shortfall_e6,
        });
        Ok(FillResult {
            shares: fill.shares,
            usdc_e6: fill.usdc_e6,
            exit_nav_e6: val.exit_nav_e6,
            supply,
        })
    }
}

fn refresh_statuses(v: &mut Account<Vault>, val: &Valuation) {
    for i in 0..v.positions.len() {
        let status = val.status(v, i);
        if v.positions[i].status != status {
            v.positions[i].status = status;
            emit!(StatusChanged { vault: v.key(), mint: v.positions[i].mint, status });
        }
    }
}

#[derive(Accounts)]
#[instruction(seed: u64)]
pub struct CreateVault<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    pub oracle_config: Account<'info, OracleConfig>,
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(
        init,
        payer = authority,
        space = 8 + Vault::INIT_SPACE,
        seeds = [b"vault", authority.key().as_ref(), &seed.to_le_bytes()],
        bump
    )]
    pub vault: Box<Account<'info, Vault>>,
    #[account(
        init,
        payer = authority,
        seeds = [b"shares", vault.key().as_ref()],
        bump,
        mint::decimals = 6,
        mint::authority = vault
    )]
    pub shares_mint: Box<Account<'info, Mint>>,
    #[account(
        init,
        payer = authority,
        associated_token::mint = usdc_mint,
        associated_token::authority = vault
    )]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ProposeToken<'info> {
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority, has_one = shares_mint)]
    pub vault: Box<Account<'info, Vault>>,
    pub shares_mint: Box<Account<'info, Mint>>,
}

#[derive(Accounts)]
pub struct ApplyToken<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority)]
    pub vault: Box<Account<'info, Vault>>,
    pub token_mint: Box<Account<'info, Mint>>,
    pub snapshot: Box<Account<'info, DepthSnapshot>>,
    #[account(
        init_if_needed,
        payer = authority,
        associated_token::mint = token_mint,
        associated_token::authority = vault
    )]
    pub vault_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AuthorityOnly<'info> {
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority)]
    pub vault: Box<Account<'info, Vault>>,
}

#[derive(Accounts)]
pub struct ProposePolicy<'info> {
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority, has_one = shares_mint)]
    pub vault: Box<Account<'info, Vault>>,
    pub shares_mint: Box<Account<'info, Mint>>,
}

#[derive(Accounts)]
pub struct AuthorityOrGuardian<'info> {
    pub signer: Signer<'info>,
    #[account(
        mut,
        constraint = signer.key() == vault.authority || signer.key() == vault.guardian
            @ VaultError::Unauthorized
    )]
    pub vault: Box<Account<'info, Vault>>,
}

#[derive(Accounts)]
pub struct Poke<'info> {
    #[account(mut)]
    pub vault: Box<Account<'info, Vault>>,
}

#[derive(Accounts)]
pub struct Deposit<'info> {
    #[account(mut)]
    pub depositor: Signer<'info>,
    #[account(mut, has_one = shares_mint, has_one = usdc_mint)]
    pub vault: Box<Account<'info, Vault>>,
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(mut)]
    pub shares_mint: Box<Account<'info, Mint>>,
    #[account(mut, associated_token::mint = usdc_mint, associated_token::authority = vault)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = usdc_mint, token::authority = depositor)]
    pub depositor_usdc: Box<Account<'info, TokenAccount>>,
    #[account(
        init_if_needed,
        payer = depositor,
        associated_token::mint = shares_mint,
        associated_token::authority = depositor
    )]
    pub depositor_shares: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

/// Accounts for one swap between the vault and its devnet pool. The swap program is fixed:
/// the vault never lends its signature to a program the manager chose.
#[derive(Accounts)]
pub struct Trade<'info> {
    #[account(mut, has_one = usdc_mint)]
    pub vault: Box<Account<'info, Vault>>,
    pub usdc_mint: Box<Account<'info, Mint>>,
    pub token_mint: Box<Account<'info, Mint>>,
    #[account(mut, associated_token::mint = token_mint, associated_token::authority = vault)]
    pub vault_token: Box<Account<'info, TokenAccount>>,
    #[account(mut, associated_token::mint = usdc_mint, associated_token::authority = vault)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    #[account(
        seeds = [b"pool", token_mint.key().as_ref(), usdc_mint.key().as_ref()],
        bump = pool.bump,
        seeds::program = devnet_cpmm::ID
    )]
    pub pool: Box<Account<'info, devnet_cpmm::Pool>>,
    #[account(mut, associated_token::mint = token_mint, associated_token::authority = pool)]
    pub pool_token: Box<Account<'info, TokenAccount>>,
    #[account(mut, associated_token::mint = usdc_mint, associated_token::authority = pool)]
    pub pool_usdc: Box<Account<'info, TokenAccount>>,
    pub swap_program: Program<'info, DevnetCpmm>,
    pub token_program: Program<'info, Token>,
}

impl<'info> Trade<'info> {
    /// Returns `(spent, received)` measured from the vault's own balances, not from anything
    /// the swap program reports.
    fn swap(&mut self, amount_in: u64, min_out: u64, token_to_usdc: bool) -> Result<(u64, u64)> {
        let (token_before, usdc_before) = (self.vault_token.amount, self.vault_usdc.amount);
        let seed = self.vault.seed.to_le_bytes();
        let seeds: &[&[u8]] = &[b"vault", self.vault.authority.as_ref(), &seed, &[self.vault.bump]];
        devnet_cpmm::cpi::swap(
            CpiContext::new_with_signer(
                devnet_cpmm::ID,
                devnet_cpmm::cpi::accounts::Swap {
                    user: self.vault.to_account_info(),
                    pool: self.pool.to_account_info(),
                    user_token: self.vault_token.to_account_info(),
                    user_usdc: self.vault_usdc.to_account_info(),
                    pool_token: self.pool_token.to_account_info(),
                    pool_usdc: self.pool_usdc.to_account_info(),
                    token_program: self.token_program.to_account_info(),
                },
                &[seeds],
            ),
            amount_in,
            min_out,
            token_to_usdc,
        )?;
        self.vault_token.reload()?;
        self.vault_usdc.reload()?;
        let (spent, received) = if token_to_usdc {
            (
                token_before.checked_sub(self.vault_token.amount),
                self.vault_usdc.amount.checked_sub(usdc_before),
            )
        } else {
            (
                usdc_before.checked_sub(self.vault_usdc.amount),
                self.vault_token.amount.checked_sub(token_before),
            )
        };
        let spent = spent.ok_or(VaultError::Slippage)?;
        let received = received.ok_or(VaultError::Slippage)?;
        require!(spent <= amount_in && received >= min_out && received > 0, VaultError::Slippage);
        Ok((spent, received))
    }
}

#[derive(Accounts)]
pub struct Rebalance<'info> {
    pub authority: Signer<'info>,
    #[account(constraint = trade.vault.authority == authority.key() @ VaultError::Unauthorized)]
    pub trade: Trade<'info>,
}

#[derive(Accounts)]
pub struct Deleverage<'info> {
    pub caller: Signer<'info>,
    pub trade: Trade<'info>,
    #[account(mut, token::mint = trade.usdc_mint, token::authority = caller)]
    pub caller_usdc: Box<Account<'info, TokenAccount>>,
}

#[derive(Accounts)]
pub struct RedeemFill<'info> {
    #[account(
        seeds = [b"queue", vault.key().as_ref()],
        bump,
        seeds::program = EXIT_QUEUE_ID
    )]
    pub queue: Signer<'info>,
    #[account(mut, has_one = shares_mint, has_one = usdc_mint)]
    pub vault: Box<Account<'info, Vault>>,
    pub usdc_mint: Box<Account<'info, Mint>>,
    pub shares_mint: Box<Account<'info, Mint>>,
    #[account(mut, associated_token::mint = usdc_mint, associated_token::authority = vault)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = usdc_mint, token::authority = queue)]
    pub queue_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}
