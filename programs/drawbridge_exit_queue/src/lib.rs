//! Epoch redemption queue. Every share redeemed in an epoch gets the same Exit-NAV price and
//! the same fill ratio, so being first earns nothing. The unfilled part rolls forward.

use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Burn, Mint, Token, TokenAccount, Transfer};
use drawbridge_math as math;
use drawbridge_vault::program::DrawbridgeVault;
use drawbridge_vault::Vault;

declare_id!("5fBtWyYMWdK27QQMavsgh5iojEsAiqXsqyRCKaCaxEkj");

#[program]
pub mod drawbridge_exit_queue {
    use super::*;

    pub fn init_queue(ctx: Context<InitQueue>, epoch_len_slots: u64) -> Result<()> {
        require!(epoch_len_slots > 0, QueueError::BadParameter);
        let now = Clock::get()?.slot;
        let q = &mut ctx.accounts.queue;
        q.vault = ctx.accounts.vault.key();
        q.shares_mint = ctx.accounts.shares_mint.key();
        q.usdc_mint = ctx.accounts.usdc_mint.key();
        q.epoch_len_slots = epoch_len_slots;
        q.current_epoch = 0;
        q.bump = ctx.bumps.queue;
        let e = &mut ctx.accounts.epoch;
        e.queue = q.key();
        e.id = 0;
        e.start_slot = now;
        e.end_slot = now.saturating_add(epoch_len_slots);
        e.bump = ctx.bumps.epoch;
        emit!(QueueCreated { queue: q.key(), vault: q.vault, epoch_len_slots });
        Ok(())
    }

    /// Locks shares into the current epoch.
    pub fn request_redeem(ctx: Context<RequestRedeem>, shares: u64) -> Result<()> {
        require!(shares > 0, QueueError::BadParameter);
        let now = Clock::get()?.slot;
        let e = &mut ctx.accounts.epoch;
        require!(now < e.end_slot, QueueError::CutoffPassed);
        let t = &mut ctx.accounts.ticket;
        if t.shares == 0 {
            t.queue = ctx.accounts.queue.key();
            t.owner = ctx.accounts.owner.key();
            t.next_epoch = e.id;
            t.bump = ctx.bumps.ticket;
        }
        require!(t.next_epoch == e.id, QueueError::ClaimFirst);
        t.shares = t.shares.checked_add(shares).ok_or(QueueError::Overflow)?;
        e.shares_requested = e.shares_requested.checked_add(shares).ok_or(QueueError::Overflow)?;
        token::transfer(
            CpiContext::new(
                Token::id(),
                Transfer {
                    from: ctx.accounts.owner_shares.to_account_info(),
                    to: ctx.accounts.escrow_shares.to_account_info(),
                    authority: ctx.accounts.owner.to_account_info(),
                },
            ),
            shares,
        )?;
        emit!(RedeemRequested { queue: t.queue, owner: t.owner, epoch: e.id, shares });
        Ok(())
    }

    /// Withdraws a request before the epoch's cutoff.
    pub fn cancel(ctx: Context<Cancel>) -> Result<()> {
        let now = Clock::get()?.slot;
        let e = &mut ctx.accounts.epoch;
        require!(now < e.end_slot, QueueError::CutoffPassed);
        let t = &ctx.accounts.ticket;
        require!(t.next_epoch == e.id, QueueError::ClaimFirst);
        let shares = t.shares;
        e.shares_requested = e.shares_requested.saturating_sub(shares);
        let q = &ctx.accounts.queue;
        let seeds: &[&[u8]] = &[b"queue", q.vault.as_ref(), &[q.bump]];
        token::transfer(
            CpiContext::new_with_signer(
                Token::id(),
                Transfer {
                    from: ctx.accounts.escrow_shares.to_account_info(),
                    to: ctx.accounts.owner_shares.to_account_info(),
                    authority: ctx.accounts.queue.to_account_info(),
                },
                &[seeds],
            ),
            shares,
        )?;
        emit!(RedeemCancelled { queue: q.key(), owner: t.owner, epoch: e.id, shares });
        Ok(())
    }

    /// Anyone may settle once the epoch has ended. The vault prices the batch from the
    /// position snapshots passed as remaining accounts.
    pub fn settle_epoch<'info>(ctx: Context<'info, SettleEpoch<'info>>) -> Result<()> {
        let now = Clock::get()?.slot;
        require!(now >= ctx.accounts.epoch.end_slot, QueueError::EpochStillOpen);
        require!(!ctx.accounts.epoch.settled, QueueError::AlreadySettled);
        let requested = ctx.accounts.epoch.shares_requested;

        let (mut filled, mut usdc, mut exit_nav, mut supply) = (0u64, 0u64, 0u64, 0u64);
        if requested > 0 {
            let q = &ctx.accounts.queue;
            let seeds: &[&[u8]] = &[b"queue", q.vault.as_ref(), &[q.bump]];
            let signer = &[seeds];
            let cpi = CpiContext::new_with_signer(
                drawbridge_vault::ID,
                drawbridge_vault::cpi::accounts::RedeemFill {
                    queue: ctx.accounts.queue.to_account_info(),
                    vault: ctx.accounts.vault.to_account_info(),
                    usdc_mint: ctx.accounts.usdc_mint.to_account_info(),
                    shares_mint: ctx.accounts.shares_mint.to_account_info(),
                    vault_usdc: ctx.accounts.vault_usdc.to_account_info(),
                    queue_usdc: ctx.accounts.escrow_usdc.to_account_info(),
                    token_program: ctx.accounts.token_program.to_account_info(),
                },
                signer,
            )
            .with_remaining_accounts(ctx.remaining_accounts.to_vec());
            let fill = drawbridge_vault::cpi::redeem_fill(cpi, requested)?.get();
            filled = fill.shares;
            usdc = fill.usdc_e6;
            exit_nav = fill.exit_nav_e6;
            supply = fill.supply;
            if filled > 0 {
                token::burn(
                    CpiContext::new_with_signer(
                        Token::id(),
                        Burn {
                            mint: ctx.accounts.shares_mint.to_account_info(),
                            from: ctx.accounts.escrow_shares.to_account_info(),
                            authority: ctx.accounts.queue.to_account_info(),
                        },
                        signer,
                    ),
                    filled,
                )?;
            }
        }

        let e = &mut ctx.accounts.epoch;
        e.shares_filled = filled;
        e.usdc_filled = usdc;
        e.exit_nav_e6 = exit_nav;
        e.supply = supply;
        e.settled = true;

        let len = ctx.accounts.queue.epoch_len_slots;
        let n = &mut ctx.accounts.next_epoch;
        n.queue = e.queue;
        n.id = e.id + 1;
        n.start_slot = now;
        n.end_slot = now.saturating_add(len);
        n.shares_requested = requested.saturating_sub(filled);
        n.bump = ctx.bumps.next_epoch;
        ctx.accounts.queue.current_epoch = n.id;
        emit!(EpochSettled {
            queue: e.queue,
            epoch: e.id,
            requested,
            filled,
            usdc_e6: usdc,
            exit_nav_e6: exit_nav,
            supply,
        });
        Ok(())
    }

    /// Collects one settled epoch. Epochs must be claimed in order.
    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        let e = &ctx.accounts.epoch;
        require!(e.settled, QueueError::NotSettled);
        require!(ctx.accounts.ticket.next_epoch == e.id, QueueError::WrongEpoch);
        let ticket_shares = ctx.accounts.ticket.shares;
        let (consumed, usdc) = if e.shares_requested == 0 {
            (0, 0)
        } else {
            math::ticket_share(ticket_shares, e.shares_requested, e.shares_filled, e.usdc_filled)
                .ok_or(QueueError::Overflow)?
        };
        if usdc > 0 {
            let q = &ctx.accounts.queue;
            let seeds: &[&[u8]] = &[b"queue", q.vault.as_ref(), &[q.bump]];
            token::transfer(
                CpiContext::new_with_signer(
                    Token::id(),
                    Transfer {
                        from: ctx.accounts.escrow_usdc.to_account_info(),
                        to: ctx.accounts.owner_usdc.to_account_info(),
                        authority: ctx.accounts.queue.to_account_info(),
                    },
                    &[seeds],
                ),
                usdc,
            )?;
        }
        let epoch_id = e.id;
        let t = &mut ctx.accounts.ticket;
        t.shares -= consumed;
        t.next_epoch = epoch_id + 1;
        emit!(Claimed {
            queue: t.queue,
            owner: t.owner,
            epoch: epoch_id,
            shares: consumed,
            usdc_e6: usdc,
        });
        Ok(())
    }
}

#[account]
#[derive(InitSpace)]
pub struct Queue {
    pub vault: Pubkey,
    pub shares_mint: Pubkey,
    pub usdc_mint: Pubkey,
    pub epoch_len_slots: u64,
    pub current_epoch: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Epoch {
    pub queue: Pubkey,
    pub id: u64,
    pub start_slot: u64,
    pub end_slot: u64,
    pub shares_requested: u64,
    pub shares_filled: u64,
    pub usdc_filled: u64,
    /// Exit-NAV of the whole vault and the share supply it was divided by.
    pub exit_nav_e6: u64,
    pub supply: u64,
    pub settled: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Ticket {
    pub queue: Pubkey,
    pub owner: Pubkey,
    pub shares: u64,
    pub next_epoch: u64,
    pub bump: u8,
}

#[derive(Accounts)]
pub struct InitQueue<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(has_one = authority, has_one = shares_mint, has_one = usdc_mint)]
    pub vault: Box<Account<'info, Vault>>,
    pub shares_mint: Box<Account<'info, Mint>>,
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(
        init,
        payer = authority,
        space = 8 + Queue::INIT_SPACE,
        seeds = [b"queue", vault.key().as_ref()],
        bump
    )]
    pub queue: Box<Account<'info, Queue>>,
    #[account(
        init,
        payer = authority,
        space = 8 + Epoch::INIT_SPACE,
        seeds = [b"epoch", queue.key().as_ref(), &0u64.to_le_bytes()],
        bump
    )]
    pub epoch: Box<Account<'info, Epoch>>,
    #[account(init, payer = authority, associated_token::mint = shares_mint, associated_token::authority = queue)]
    pub escrow_shares: Box<Account<'info, TokenAccount>>,
    #[account(init, payer = authority, associated_token::mint = usdc_mint, associated_token::authority = queue)]
    pub escrow_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RequestRedeem<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(has_one = shares_mint)]
    pub queue: Box<Account<'info, Queue>>,
    #[account(
        mut,
        seeds = [b"epoch", queue.key().as_ref(), &queue.current_epoch.to_le_bytes()],
        bump = epoch.bump
    )]
    pub epoch: Box<Account<'info, Epoch>>,
    #[account(
        init_if_needed,
        payer = owner,
        space = 8 + Ticket::INIT_SPACE,
        seeds = [b"ticket", queue.key().as_ref(), owner.key().as_ref()],
        bump
    )]
    pub ticket: Box<Account<'info, Ticket>>,
    pub shares_mint: Box<Account<'info, Mint>>,
    #[account(mut, token::mint = shares_mint, token::authority = owner)]
    pub owner_shares: Box<Account<'info, TokenAccount>>,
    #[account(mut, associated_token::mint = shares_mint, associated_token::authority = queue)]
    pub escrow_shares: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Cancel<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(has_one = shares_mint)]
    pub queue: Box<Account<'info, Queue>>,
    #[account(
        mut,
        seeds = [b"epoch", queue.key().as_ref(), &queue.current_epoch.to_le_bytes()],
        bump = epoch.bump
    )]
    pub epoch: Box<Account<'info, Epoch>>,
    #[account(
        mut,
        close = owner,
        has_one = owner,
        seeds = [b"ticket", queue.key().as_ref(), owner.key().as_ref()],
        bump = ticket.bump
    )]
    pub ticket: Box<Account<'info, Ticket>>,
    pub shares_mint: Box<Account<'info, Mint>>,
    #[account(mut, token::mint = shares_mint, token::authority = owner)]
    pub owner_shares: Box<Account<'info, TokenAccount>>,
    #[account(mut, associated_token::mint = shares_mint, associated_token::authority = queue)]
    pub escrow_shares: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct SettleEpoch<'info> {
    #[account(mut)]
    pub caller: Signer<'info>,
    #[account(mut, has_one = vault, has_one = shares_mint, has_one = usdc_mint)]
    pub queue: Box<Account<'info, Queue>>,
    #[account(
        mut,
        seeds = [b"epoch", queue.key().as_ref(), &queue.current_epoch.to_le_bytes()],
        bump = epoch.bump
    )]
    pub epoch: Box<Account<'info, Epoch>>,
    #[account(
        init,
        payer = caller,
        space = 8 + Epoch::INIT_SPACE,
        seeds = [b"epoch", queue.key().as_ref(), &(queue.current_epoch + 1).to_le_bytes()],
        bump
    )]
    pub next_epoch: Box<Account<'info, Epoch>>,
    #[account(mut)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut)]
    pub shares_mint: Box<Account<'info, Mint>>,
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(mut, associated_token::mint = usdc_mint, associated_token::authority = vault)]
    pub vault_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, associated_token::mint = shares_mint, associated_token::authority = queue)]
    pub escrow_shares: Box<Account<'info, TokenAccount>>,
    #[account(mut, associated_token::mint = usdc_mint, associated_token::authority = queue)]
    pub escrow_usdc: Box<Account<'info, TokenAccount>>,
    pub vault_program: Program<'info, DrawbridgeVault>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(has_one = usdc_mint)]
    pub queue: Box<Account<'info, Queue>>,
    #[account(
        seeds = [b"epoch", queue.key().as_ref(), &epoch.id.to_le_bytes()],
        bump = epoch.bump
    )]
    pub epoch: Box<Account<'info, Epoch>>,
    #[account(
        mut,
        has_one = owner,
        seeds = [b"ticket", queue.key().as_ref(), owner.key().as_ref()],
        bump = ticket.bump
    )]
    pub ticket: Box<Account<'info, Ticket>>,
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(mut, token::mint = usdc_mint, token::authority = owner)]
    pub owner_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, associated_token::mint = usdc_mint, associated_token::authority = queue)]
    pub escrow_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[event]
pub struct QueueCreated {
    pub queue: Pubkey,
    pub vault: Pubkey,
    pub epoch_len_slots: u64,
}
#[event]
pub struct RedeemRequested {
    pub queue: Pubkey,
    pub owner: Pubkey,
    pub epoch: u64,
    pub shares: u64,
}
#[event]
pub struct RedeemCancelled {
    pub queue: Pubkey,
    pub owner: Pubkey,
    pub epoch: u64,
    pub shares: u64,
}
#[event]
pub struct EpochSettled {
    pub queue: Pubkey,
    pub epoch: u64,
    pub requested: u64,
    pub filled: u64,
    pub usdc_e6: u64,
    pub exit_nav_e6: u64,
    pub supply: u64,
}
#[event]
pub struct Claimed {
    pub queue: Pubkey,
    pub owner: Pubkey,
    pub epoch: u64,
    pub shares: u64,
    pub usdc_e6: u64,
}

#[error_code]
pub enum QueueError {
    #[msg("parameter out of range")]
    BadParameter,
    #[msg("arithmetic overflow")]
    Overflow,
    #[msg("the epoch cutoff has passed")]
    CutoffPassed,
    #[msg("claim settled epochs first")]
    ClaimFirst,
    #[msg("the epoch has not ended")]
    EpochStillOpen,
    #[msg("the epoch is already settled")]
    AlreadySettled,
    #[msg("the epoch is not settled")]
    NotSettled,
    #[msg("claim epochs in order")]
    WrongEpoch,
}
