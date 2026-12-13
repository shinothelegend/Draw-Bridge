use anchor_lang::prelude::*;

#[error_code]
pub enum VaultError {
    #[msg("policy value out of range")]
    BadPolicy,
    #[msg("not authorised")]
    Unauthorized,
    #[msg("vault is paused")]
    Paused,
    #[msg("amount must be positive")]
    ZeroAmount,
    #[msg("arithmetic overflow")]
    MathOverflow,
    #[msg("snapshot accounts do not match the positions")]
    SnapshotMismatch,
    #[msg("attested data is stale")]
    StaleSnapshot,
    #[msg("token is not in this vault")]
    UnknownToken,
    #[msg("token is already listed")]
    AlreadyListed,
    #[msg("vault holds the maximum number of tokens")]
    TooManyTokens,
    #[msg("no matching proposal")]
    NothingPending,
    #[msg("timelock has not elapsed")]
    TimelockRunning,
    #[msg("holder concentration is above the veto")]
    ConcentrationVeto,
    #[msg("no attested depth for this token")]
    NoDepth,
    #[msg("token is closed to buys")]
    BuyBlocked,
    #[msg("position would exceed its cap")]
    CapExceeded,
    #[msg("long-tail allocation would exceed the limit")]
    LongtailExceeded,
    #[msg("USDC buffer would fall below the floor")]
    BufferFloor,
    #[msg("not enough balance")]
    Insufficient,
    #[msg("swap returned less than the attested price allows")]
    Slippage,
    #[msg("deposit would exceed the vault limit")]
    TvlCap,
    #[msg("position still holds tokens")]
    PositionNotEmpty,
    #[msg("nothing to deleverage")]
    NothingToDeleverage,
    #[msg("sale is larger than allowed in one call")]
    ChunkTooLarge,
    #[msg("wait before the next sale of this token")]
    Cooldown,
}
