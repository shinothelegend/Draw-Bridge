//! Parser for the data of one native Ed25519 precompile instruction.
//!
//! The precompile verifies whatever its offsets point at, which may live in *other*
//! instructions. All three instruction indices must therefore be `u16::MAX` ("this
//! instruction"), otherwise the bytes read here would not be the bytes that were verified.

pub struct Signed<'a> {
    pub pubkey: [u8; 32],
    pub message: &'a [u8],
}

/// Returns `None` unless `data` holds exactly one self-contained signature.
pub fn parse(data: &[u8]) -> Option<Signed<'_>> {
    if data.len() < 16 || data[0] != 1 {
        return None;
    }
    let rd = |o: usize| u16::from_le_bytes([data[o], data[o + 1]]);
    let (sig_off, sig_ix) = (rd(2) as usize, rd(4));
    let (pk_off, pk_ix) = (rd(6) as usize, rd(8));
    let (msg_off, msg_len, msg_ix) = (rd(10) as usize, rd(12) as usize, rd(14));
    if sig_ix != u16::MAX || pk_ix != u16::MAX || msg_ix != u16::MAX {
        return None;
    }
    data.get(sig_off..sig_off.checked_add(64)?)?;
    let pk = data.get(pk_off..pk_off.checked_add(32)?)?;
    let message = data.get(msg_off..msg_off.checked_add(msg_len)?)?;
    let mut pubkey = [0u8; 32];
    pubkey.copy_from_slice(pk);
    Some(Signed { pubkey, message })
}
