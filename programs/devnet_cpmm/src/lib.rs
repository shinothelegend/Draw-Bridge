//! Minimal constant-product AMM so that vault execution on devnet is a real on-chain swap.
//! One pool per (token, USDC) pair; only the creator provides liquidity.

use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

declare_id!("A8oqtFRXTcAdccDo4xS8SEYZerrVaXrRCjwJpFkwWasL");

pub const MAX_FEE_BPS: u16 = 1_000;

#[program]
pub mod devnet_cpmm {
    use super::*;

    pub fn init_pool(ctx: Context<InitPool>, fee_bps: u16) -> Result<()> {
        require!(fee_bps <= MAX_FEE_BPS, CpmmError::BadParameter);
        let p = &mut ctx.accounts.pool;
        p.creator = ctx.accounts.creator.key();
        p.token_mint = ctx.accounts.token_mint.key();
        p.usdc_mint = ctx.accounts.usdc_mint.key();
        p.fee_bps = fee_bps;
        p.bump = ctx.bumps.pool;
        emit!(PoolCreated { pool: p.key(), token_mint: p.token_mint, fee_bps });
        Ok(())
    }

    pub fn add_liquidity(ctx: Context<AddLiquidity>, token_amount: u64, usdc_amount: u64) -> Result<()> {
        let a = &ctx.accounts;
        for (from, to, amount) in [
            (&a.creator_token, &a.pool_token, token_amount),
            (&a.creator_usdc, &a.pool_usdc, usdc_amount),
        ] {
            if amount > 0 {
                token::transfer(
                    CpiContext::new(
                        Token::id(),
                        Transfer {
                            from: from.to_account_info(),
                            to: to.to_account_info(),
                            authority: a.creator.to_account_info(),
                        },
                    ),
                    amount,
                )?;
            }
        }
        emit!(LiquidityAdded { pool: a.pool.key(), token_amount, usdc_amount });
        Ok(())
    }

    pub fn swap(ctx: Context<Swap>, amount_in: u64, min_out: u64, token_to_usdc: bool) -> Result<()> {
        require!(amount_in > 0, CpmmError::BadParameter);
        let a = &ctx.accounts;
        let (user_in, pool_in, pool_out, user_out) = if token_to_usdc {
            (&a.user_token, &a.pool_token, &a.pool_usdc, &a.user_usdc)
        } else {
            (&a.user_usdc, &a.pool_usdc, &a.pool_token, &a.user_token)
        };
        let out = amount_out(amount_in, pool_in.amount, pool_out.amount, a.pool.fee_bps)
            .ok_or(CpmmError::NoLiquidity)?;
        require!(out > 0 && out >= min_out, CpmmError::Slippage);

        token::transfer(
            CpiContext::new(
                Token::id(),
                Transfer {
                    from: user_in.to_account_info(),
                    to: pool_in.to_account_info(),
                    authority: a.user.to_account_info(),
                },
            ),
            amount_in,
        )?;
        let seeds: &[&[u8]] = &[
            b"pool",
            a.pool.token_mint.as_ref(),
            a.pool.usdc_mint.as_ref(),
            &[a.pool.bump],
        ];
        token::transfer(
            CpiContext::new_with_signer(
                Token::id(),
                Transfer {
                    from: pool_out.to_account_info(),
                    to: user_out.to_account_info(),
                    authority: a.pool.to_account_info(),
                },
                &[seeds],
            ),
            out,
        )?;
        emit!(Swapped { pool: a.pool.key(), token_to_usdc, amount_in, amount_out: out });
        Ok(())
    }
}

/// `y * dx' / (x + dx')` with the fee taken from the input, rounded down.
pub fn amount_out(amount_in: u64, reserve_in: u64, reserve_out: u64, fee_bps: u16) -> Option<u64> {
    if reserve_in == 0 || reserve_out == 0 {
        return None;
    }
    let dx = (amount_in as u128) * (10_000u128.checked_sub(fee_bps as u128)?) / 10_000;
    let num = dx.checked_mul(reserve_out as u128)?;
    u64::try_from(num / (reserve_in as u128 + dx)).ok()
}

#[account]
#[derive(InitSpace)]
pub struct Pool {
    pub creator: Pubkey,
    pub token_mint: Pubkey,
    pub usdc_mint: Pubkey,
    pub fee_bps: u16,
    pub bump: u8,
}

#[derive(Accounts)]
pub struct InitPool<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    pub token_mint: Account<'info, Mint>,
    pub usdc_mint: Account<'info, Mint>,
    #[account(
        init,
        payer = creator,
        space = 8 + Pool::INIT_SPACE,
        seeds = [b"pool", token_mint.key().as_ref(), usdc_mint.key().as_ref()],
        bump
    )]
    pub pool: Account<'info, Pool>,
    #[account(init, payer = creator, associated_token::mint = token_mint, associated_token::authority = pool)]
    pub pool_token: Account<'info, TokenAccount>,
    #[account(init, payer = creator, associated_token::mint = usdc_mint, associated_token::authority = pool)]
    pub pool_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AddLiquidity<'info> {
    pub creator: Signer<'info>,
    #[account(has_one = creator)]
    pub pool: Account<'info, Pool>,
    #[account(mut, token::mint = pool.token_mint, token::authority = creator)]
    pub creator_token: Account<'info, TokenAccount>,
    #[account(mut, token::mint = pool.usdc_mint, token::authority = creator)]
    pub creator_usdc: Account<'info, TokenAccount>,
    #[account(mut, associated_token::mint = pool.token_mint, associated_token::authority = pool)]
    pub pool_token: Account<'info, TokenAccount>,
    #[account(mut, associated_token::mint = pool.usdc_mint, associated_token::authority = pool)]
    pub pool_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Swap<'info> {
    pub user: Signer<'info>,
    pub pool: Account<'info, Pool>,
    #[account(mut, token::mint = pool.token_mint, token::authority = user)]
    pub user_token: Account<'info, TokenAccount>,
    #[account(mut, token::mint = pool.usdc_mint, token::authority = user)]
    pub user_usdc: Account<'info, TokenAccount>,
    #[account(mut, associated_token::mint = pool.token_mint, associated_token::authority = pool)]
    pub pool_token: Account<'info, TokenAccount>,
    #[account(mut, associated_token::mint = pool.usdc_mint, associated_token::authority = pool)]
    pub pool_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[event]
pub struct PoolCreated {
    pub pool: Pubkey,
    pub token_mint: Pubkey,
    pub fee_bps: u16,
}
#[event]
pub struct LiquidityAdded {
    pub pool: Pubkey,
    pub token_amount: u64,
    pub usdc_amount: u64,
}
#[event]
pub struct Swapped {
    pub pool: Pubkey,
    pub token_to_usdc: bool,
    pub amount_in: u64,
    pub amount_out: u64,
}

#[error_code]
pub enum CpmmError {
    #[msg("parameter out of range")]
    BadParameter,
    #[msg("pool has no liquidity")]
    NoLiquidity,
    #[msg("output below the minimum")]
    Slippage,
}
