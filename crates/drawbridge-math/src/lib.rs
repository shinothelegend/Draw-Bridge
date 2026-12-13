//! Deterministic risk math. No Solana dependencies, so it is property-tested natively and
//! mirrored bit-for-bit by the TypeScript engine in `packages/core`.
//!
//! Units: USD amounts are micro-USD (1e6). Token prices are USD per whole token scaled by 1e12,
//! because long-tail prices such as $0.00002 lose up to 5% precision at 1e6.
//! All divisions round down unless a function says otherwise.

#![forbid(unsafe_code)]

pub mod ed25519;
pub mod message;

pub const BPS: u128 = 10_000;
pub const PRICE_SCALE: u128 = 1_000_000_000_000;
pub const USD_SCALE: u128 = 1_000_000;

fn sat(v: u128) -> u64 {
    u64::try_from(v).unwrap_or(u64::MAX)
}

/// `a * b / d`, rounded down. Returns `None` on overflow or a zero divisor.
pub fn mul_div(a: u64, b: u64, d: u64) -> Option<u64> {
    if d == 0 {
        return None;
    }
    u64::try_from((a as u128).checked_mul(b as u128)? / d as u128).ok()
}

/// USD that can be sold into a constant-product pool whose quote side holds `quote_e6`
/// before the average execution price is `impact_bps` below spot: `H * i / (1 - i)`.
pub fn pool_depth_e6(quote_e6: u64, impact_bps: u16) -> u64 {
    let i = impact_bps as u128;
    if i >= BPS {
        return 0;
    }
    sat(quote_e6 as u128 * i / (BPS - i))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PoolIn {
    pub quote_e6: u64,
    pub age_haircut_bps: u16,
    pub type_haircut_bps: u16,
}

/// Linear from 10_000 at `free` down to `floor` at `max`, flat outside that range.
pub fn concentration_haircut_bps(top10_bps: u16, free: u16, max: u16, floor: u16) -> u16 {
    if top10_bps <= free || max <= free {
        return 10_000;
    }
    if top10_bps >= max {
        return floor;
    }
    let span = (max - free) as u32;
    let drop = (10_000u32.saturating_sub(floor as u32)) * (top10_bps - free) as u32 / span;
    (10_000u32 - drop) as u16
}

pub fn token_depth_e6(pools: &[PoolIn], impact_bps: u16, conc_haircut_bps: u16) -> u64 {
    let mut sum: u128 = 0;
    for p in pools {
        let d = pool_depth_e6(p.quote_e6, impact_bps) as u128;
        let d = d * p.age_haircut_bps as u128 / BPS;
        let d = d * p.type_haircut_bps as u128 / BPS;
        sum = sum.saturating_add(d);
    }
    sat(sum * conc_haircut_bps as u128 / BPS)
}

/// `cap = min(max_nav_bps * NAV, depth_k_bps * depth)`
pub fn token_cap(nav_e6: u64, depth_e6: u64, max_nav_bps: u16, depth_k_bps: u32) -> u64 {
    let a = nav_e6 as u128 * max_nav_bps as u128 / BPS;
    let b = depth_e6 as u128 * depth_k_bps as u128 / BPS;
    sat(a.min(b))
}

/// Spot value in micro-USD of `amount` base units.
pub fn value_e6(amount: u64, price_e12: u64, decimals: u8) -> u64 {
    let Some(unit) = 10u128.checked_pow(decimals as u32) else {
        return 0;
    };
    let Some(raw) = (amount as u128).checked_mul(price_e12 as u128) else {
        return u64::MAX;
    };
    sat(raw / unit / (PRICE_SCALE / USD_SCALE))
}

/// Base units worth `usd_e6` at `price_e12`.
pub fn amount_for_value(usd_e6: u64, price_e12: u64, decimals: u8) -> u64 {
    if price_e12 == 0 {
        return 0;
    }
    let Some(unit) = 10u128.checked_pow(decimals as u32) else {
        return 0;
    };
    let Some(raw) = (usd_e6 as u128 * (PRICE_SCALE / USD_SCALE)).checked_mul(unit) else {
        return u64::MAX;
    };
    sat(raw / price_e12 as u128)
}

/// Half-reserve equivalent implied by a depth figure: `H = D * (1 - i) / i`.
fn virtual_quote(depth_e6: u64, impact_bps: u16) -> u128 {
    if impact_bps == 0 || impact_bps as u128 >= BPS {
        return 0;
    }
    depth_e6 as u128 * (BPS - impact_bps as u128) / impact_bps as u128
}

/// Average price impact of selling `sell_e6` into depth measured at `i_bps`.
pub fn impact_bps(sell_e6: u64, depth_e6: u64, i_bps: u16) -> u16 {
    let h = virtual_quote(depth_e6, i_bps);
    if h == 0 {
        return 10_000;
    }
    (sell_e6 as u128 * BPS / (h + sell_e6 as u128)).min(BPS) as u16
}

/// Proceeds of selling a position worth `spot_e6` all at once: `S * H / (H + S)`.
pub fn exit_value(spot_e6: u64, depth_e6: u64, i_bps: u16) -> u64 {
    let h = virtual_quote(depth_e6, i_bps);
    if h == 0 || spot_e6 == 0 {
        return 0;
    }
    let s = spot_e6 as u128;
    match s.checked_mul(h) {
        Some(p) => sat(p / (h + s)),
        None => sat(h.min(s)),
    }
}

/// Depth after the asymmetric ramp. Stale data counts as zero depth.
#[allow(clippy::too_many_arguments)]
pub fn effective_depth(
    base: u64,
    target: u64,
    ramp_start_slot: u64,
    last_slot: u64,
    now: u64,
    ramp_slots: u64,
    max_age_slots: u64,
) -> u64 {
    if now.saturating_sub(last_slot) > max_age_slots {
        return 0;
    }
    ramped_depth(base, target, ramp_start_slot, now, ramp_slots)
}

/// Ramp without the staleness rule: the value a new snapshot ramps from.
pub fn ramped_depth(base: u64, target: u64, start: u64, now: u64, ramp_slots: u64) -> u64 {
    if target <= base {
        return target;
    }
    if ramp_slots == 0 {
        return target;
    }
    let elapsed = now.saturating_sub(start).min(ramp_slots) as u128;
    base + ((target - base) as u128 * elapsed / ramp_slots as u128) as u64
}

/// Decreases apply at once; increases start a new ramp from the current value.
/// Returns `(base, target)`.
pub fn next_ramp(current: u64, new: u64) -> (u64, u64) {
    if new < current {
        (new, new)
    } else {
        (current, new)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    Open,
    Capped,
    Raised,
    Sealed,
}

pub struct StatusIn {
    pub paused: bool,
    pub stale: bool,
    pub depth_e6: u64,
    pub conc_top10_bps: u16,
    pub conc_veto_bps: u16,
    pub position_e6: u64,
    pub cap_e6: u64,
}

pub fn derive_status(s: StatusIn) -> Status {
    if s.paused || s.stale || s.depth_e6 == 0 {
        Status::Sealed
    } else if s.conc_top10_bps > s.conc_veto_bps || s.position_e6 > s.cap_e6 {
        Status::Raised
    } else if s.position_e6 as u128 * 10 >= s.cap_e6 as u128 * 9 {
        Status::Capped
    } else {
        Status::Open
    }
}

/// Smallest acceptable USDC for selling `amount` at the attested price.
pub fn min_usdc_out(amount: u64, price_e12: u64, decimals: u8, max_slippage_bps: u16) -> u64 {
    let v = value_e6(amount, price_e12, decimals) as u128;
    sat(v * BPS.saturating_sub(max_slippage_bps as u128) / BPS)
}

/// Smallest acceptable token amount for spending `usdc_e6` at the attested price.
pub fn min_token_out(usdc_e6: u64, price_e12: u64, decimals: u8, max_slippage_bps: u16) -> u64 {
    let v = amount_for_value(usdc_e6, price_e12, decimals) as u128;
    sat(v * BPS.saturating_sub(max_slippage_bps as u128) / BPS)
}

/// Shares minted at spot NAV. The first deposit is 1:1.
pub fn shares_for_deposit(amount_e6: u64, supply: u64, nav_e6: u64) -> Option<u64> {
    if supply == 0 {
        return Some(amount_e6);
    }
    mul_div(amount_e6, supply, nav_e6)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Fill {
    pub shares: u64,
    pub usdc_e6: u64,
    /// Value requested but not paid this epoch.
    pub shortfall_e6: u64,
}

/// Fill a redemption batch at Exit-NAV from at most `available_e6`.
pub fn fill_epoch(requested: u64, supply: u64, exit_nav_e6: u64, available_e6: u64) -> Option<Fill> {
    if requested > supply || supply == 0 {
        return None;
    }
    let owed = mul_div(requested, exit_nav_e6, supply)?;
    if owed == 0 {
        // Never destroy shares for nothing: the batch stays queued.
        return Some(Fill { shares: 0, usdc_e6: 0, shortfall_e6: 0 });
    }
    if owed <= available_e6 {
        return Some(Fill { shares: requested, usdc_e6: owed, shortfall_e6: 0 });
    }
    let shares = mul_div(available_e6, supply, exit_nav_e6)?;
    let usdc_e6 = mul_div(shares, exit_nav_e6, supply)?;
    Some(Fill { shares, usdc_e6, shortfall_e6: owed - usdc_e6 })
}

/// One ticket's part of a settled epoch: `(shares consumed, usdc paid)`.
/// Shares round up and USDC rounds down, so tickets can never claim more than the epoch holds.
pub fn ticket_share(
    ticket_shares: u64,
    epoch_requested: u64,
    epoch_filled: u64,
    epoch_usdc: u64,
) -> Option<(u64, u64)> {
    if epoch_requested == 0 || epoch_filled > epoch_requested {
        return None;
    }
    let r = epoch_requested as u128;
    let consumed = (ticket_shares as u128 * epoch_filled as u128 + r - 1) / r;
    let usdc = ticket_shares as u128 * epoch_usdc as u128 / r;
    Some((
        sat(consumed.min(ticket_shares as u128)),
        sat(usdc.min(epoch_usdc as u128)),
    ))
}

#[cfg(test)]
mod tests;
