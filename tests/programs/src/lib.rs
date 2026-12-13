//! Test harness: the real compiled programs inside LiteSVM, with real Ed25519 verification.
//! Numbers here are test inputs for the program rules, not market data.

use anchor_lang::{
    prelude::Pubkey,
    solana_program::instruction::{AccountMeta, Instruction},
    AccountDeserialize, InstructionData, ToAccountMetas,
};
use drawbridge_math::message;
use drawbridge_oracle::SnapshotArgs;
use drawbridge_vault::Policy;
use litesvm::LiteSVM;
use solana_keypair::Keypair;
use solana_message::{Message, VersionedMessage};
use solana_signer::Signer;
use solana_transaction::versioned::VersionedTransaction;

pub const TOKEN: Pubkey = anchor_spl::token::ID;
pub const ATA: Pubkey = anchor_spl::associated_token::ID;
pub const SYSTEM: Pubkey = anchor_lang::system_program::ID;
pub const ED25519: Pubkey = anchor_lang::prelude::pubkey!("Ed25519SigVerify111111111111111111111111111");
pub const IX_SYSVAR: Pubkey = anchor_lang::prelude::pubkey!("Sysvar1nstructions1111111111111111111111111");
pub const THIS_IX: u16 = u16::MAX;

/// $1 in micro-USD.
pub const USD: u64 = 1_000_000;
/// $0.50 per token at 1e12 scale.
pub const HALF_DOLLAR: u64 = 500_000_000_000;

pub type SendResult = Result<Vec<String>, String>;

pub fn pda(seeds: &[&[u8]], program: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(seeds, program).0
}

pub fn ata(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    pda(&[owner.as_ref(), TOKEN.as_ref(), mint.as_ref()], &ATA)
}

pub fn ix<A: ToAccountMetas, D: InstructionData>(program: Pubkey, accounts: A, data: D) -> Instruction {
    Instruction::new_with_bytes(program, &data.data(), accounts.to_account_metas(None))
}

pub fn with_remaining(mut i: Instruction, extra: &[Pubkey]) -> Instruction {
    i.accounts
        .extend(extra.iter().map(|k| AccountMeta::new_readonly(*k, false)));
    i
}

/// Build one Ed25519 precompile instruction with chosen instruction indices.
pub fn ed25519_ix_with_indices(signer: &Keypair, msg: &[u8], indices: [u16; 3]) -> Instruction {
    let signature = signer.sign_message(msg);
    let (pk_off, sig_off, msg_off) = (16u16, 48u16, 112u16);
    let mut data = vec![1u8, 0];
    for v in [sig_off, indices[0], pk_off, indices[1], msg_off, msg.len() as u16, indices[2]] {
        data.extend_from_slice(&v.to_le_bytes());
    }
    data.extend_from_slice(signer.pubkey().as_ref());
    data.extend_from_slice(signature.as_ref());
    data.extend_from_slice(msg);
    Instruction { program_id: ED25519, accounts: vec![], data }
}

pub fn ed25519_ix(signer: &Keypair, msg: &[u8]) -> Instruction {
    ed25519_ix_with_indices(signer, msg, [THIS_IX; 3])
}

pub struct Token {
    pub mint: Pubkey,
    pub pool: Pubkey,
    pub pool_token: Pubkey,
    pub pool_usdc: Pubkey,
    pub snapshot: Pubkey,
    pub epoch: u64,
}

pub struct World {
    pub svm: LiteSVM,
    pub admin: Keypair,
    pub attestors: Vec<Keypair>,
    pub registry: Pubkey,
    pub config: Pubkey,
    pub usdc: Pubkey,
    pub tokens: Vec<Token>,
    pub vault: Pubkey,
    pub shares: Pubkey,
    pub guardian: Keypair,
}

pub fn default_policy() -> Policy {
    Policy {
        max_nav_bps_per_token: 5_000,
        depth_k_bps: 10_000,
        max_longtail_bps: 8_000,
        min_buffer_bps: 1_000,
        conc_veto_bps: 6_000,
        max_slippage_bps: 300,
        deleverage_bounty_bps: 20,
        max_age_slots: 1_000,
        timelock_slots: 500,
        max_tvl_e6: 10_000_000 * USD,
    }
}

fn program(svm: &mut LiteSVM, id: Pubkey, name: &str) {
    let path = format!("{}/../../target/deploy/{name}.so", env!("CARGO_MANIFEST_DIR"));
    let bytes = std::fs::read(&path).unwrap_or_else(|_| panic!("run `anchor build` first: {path}"));
    svm.add_program(id, &bytes).unwrap();
}

impl World {
    /// Programs, a 2-of-3 registry, an oracle config and a test USDC mint.
    pub fn new(ramp_slots: u64) -> World {
        let mut svm = LiteSVM::new();
        program(&mut svm, drawbridge_registry::ID, "drawbridge_registry");
        program(&mut svm, drawbridge_oracle::ID, "drawbridge_oracle");
        program(&mut svm, drawbridge_vault::ID, "drawbridge_vault");
        program(&mut svm, drawbridge_exit_queue::ID, "drawbridge_exit_queue");
        program(&mut svm, devnet_cpmm::ID, "devnet_cpmm");
        svm.warp_to_slot(1_000);

        let admin = Keypair::new();
        svm.airdrop(&admin.pubkey(), 1_000_000_000_000).unwrap();
        let registry = pda(&[b"registry", admin.pubkey().as_ref()], &drawbridge_registry::ID);
        let config = pda(&[b"config", admin.pubkey().as_ref()], &drawbridge_oracle::ID);
        let guardian = Keypair::new();
        svm.airdrop(&guardian.pubkey(), 1_000_000_000).unwrap();

        let mut w = World {
            svm,
            admin,
            attestors: Vec::new(),
            registry,
            config,
            usdc: Pubkey::default(),
            tokens: Vec::new(),
            vault: Pubkey::default(),
            shares: Pubkey::default(),
            guardian,
        };

        let init = ix(
            drawbridge_registry::ID,
            drawbridge_registry::accounts::InitRegistry {
                admin: w.admin.pubkey(),
                registry,
                system_program: SYSTEM,
            },
            drawbridge_registry::instruction::InitRegistry {
                threshold: 2,
                min_stake: 1_000_000,
                cooldown_slots: 100,
            },
        );
        w.send_admin(&[init]).unwrap();
        for _ in 0..3 {
            let a = w.funded();
            w.register(&a).unwrap();
            w.attestors.push(a);
        }
        let cfg = ix(
            drawbridge_oracle::ID,
            drawbridge_oracle::accounts::InitConfig {
                admin: w.admin.pubkey(),
                registry,
                config,
                system_program: SYSTEM,
            },
            drawbridge_oracle::instruction::InitConfig {
                ramp_slots,
                max_observed_lag_slots: 50,
            },
        );
        w.send_admin(&[cfg]).unwrap();
        w.usdc = w.new_mint(6);
        w
    }

    pub fn send(&mut self, ixs: &[Instruction], signers: &[&Keypair]) -> SendResult {
        self.svm.expire_blockhash();
        let msg = Message::new_with_blockhash(ixs, Some(&signers[0].pubkey()), &self.svm.latest_blockhash());
        let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
        match self.svm.send_transaction(tx) {
            Ok(meta) => Ok(meta.logs),
            Err(f) => Err(format!("{:?}\n{}", f.err, f.meta.logs.join("\n"))),
        }
    }

    pub fn send_admin(&mut self, ixs: &[Instruction]) -> SendResult {
        let admin = self.admin.insecure_clone();
        self.send(ixs, &[&admin])
    }

    pub fn now(&self) -> u64 {
        self.svm.get_sysvar::<anchor_lang::solana_program::clock::Clock>().slot
    }

    pub fn advance(&mut self, slots: u64) {
        let slot = self.now() + slots;
        self.svm.warp_to_slot(slot);
    }

    pub fn funded(&mut self) -> Keypair {
        let k = Keypair::new();
        self.svm.airdrop(&k.pubkey(), 10_000_000_000).unwrap();
        k
    }

    pub fn read<T: AccountDeserialize>(&self, key: &Pubkey) -> T {
        let a = self.svm.get_account(key).expect("account missing");
        T::try_deserialize(&mut a.data.as_slice()).expect("bad account data")
    }

    pub fn lamports(&self, key: &Pubkey) -> u64 {
        self.svm.get_account(key).map(|a| a.lamports).unwrap_or(0)
    }

    pub fn register(&mut self, attestor: &Keypair) -> SendResult {
        let i = ix(
            drawbridge_registry::ID,
            drawbridge_registry::accounts::RegisterAttestor {
                admin: self.admin.pubkey(),
                attestor: attestor.pubkey(),
                registry: self.registry,
                system_program: SYSTEM,
            },
            drawbridge_registry::instruction::RegisterAttestor { stake: 2_000_000 },
        );
        let admin = self.admin.insecure_clone();
        self.send(&[i], &[&admin, attestor])
    }

    // ---- SPL accounts, written directly ----

    fn put(&mut self, key: Pubkey, data: Vec<u8>) {
        let lamports = self.svm.minimum_balance_for_rent_exemption(data.len());
        let mut account = self.svm.get_account(&self.admin.pubkey()).unwrap();
        account.lamports = lamports;
        account.data = data;
        account.owner = TOKEN;
        self.svm.set_account(key, account).unwrap();
    }

    pub fn new_mint(&mut self, decimals: u8) -> Pubkey {
        let key = Keypair::new().pubkey();
        let mut d = vec![0u8; 82];
        d[0..4].copy_from_slice(&1u32.to_le_bytes());
        d[4..36].copy_from_slice(self.admin.pubkey().as_ref());
        d[44] = decimals;
        d[45] = 1;
        self.put(key, d);
        key
    }

    pub fn set_balance(&mut self, owner: &Pubkey, mint: &Pubkey, amount: u64) -> Pubkey {
        let key = ata(owner, mint);
        let mut d = vec![0u8; 165];
        d[0..32].copy_from_slice(mint.as_ref());
        d[32..64].copy_from_slice(owner.as_ref());
        d[64..72].copy_from_slice(&amount.to_le_bytes());
        d[108] = 1;
        self.put(key, d);
        key
    }

    pub fn balance(&self, account: &Pubkey) -> u64 {
        self.svm
            .get_account(account)
            .map(|a| u64::from_le_bytes(a.data[64..72].try_into().unwrap()))
            .unwrap_or(0)
    }

    pub fn supply(&self, mint: &Pubkey) -> u64 {
        u64::from_le_bytes(self.svm.get_account(mint).unwrap().data[36..44].try_into().unwrap())
    }

    // ---- oracle ----

    /// Add a 6-decimal test token with a deep devnet pool priced at $0.50.
    pub fn add_token(&mut self) -> usize {
        let mint = self.new_mint(6);
        let pool = pda(&[b"pool", mint.as_ref(), self.usdc.as_ref()], &devnet_cpmm::ID);
        let (pool_token, pool_usdc) = (ata(&pool, &mint), ata(&pool, &self.usdc));
        let admin = self.admin.pubkey();
        let init = ix(
            devnet_cpmm::ID,
            devnet_cpmm::accounts::InitPool {
                creator: admin,
                token_mint: mint,
                usdc_mint: self.usdc,
                pool,
                pool_token,
                pool_usdc,
                token_program: TOKEN,
                associated_token_program: ATA,
                system_program: SYSTEM,
            },
            devnet_cpmm::instruction::InitPool { fee_bps: 30 },
        );
        self.send_admin(&[init]).unwrap();
        let usdc = self.usdc;
        self.set_balance(&admin, &mint, 2_000_000 * USD);
        self.set_balance(&admin, &usdc, 1_000_000 * USD);
        let add = ix(
            devnet_cpmm::ID,
            devnet_cpmm::accounts::AddLiquidity {
                creator: admin,
                pool,
                creator_token: ata(&admin, &mint),
                creator_usdc: ata(&admin, &usdc),
                pool_token,
                pool_usdc,
                token_program: TOKEN,
            },
            devnet_cpmm::instruction::AddLiquidity {
                token_amount: 2_000_000 * USD,
                usdc_amount: 1_000_000 * USD,
            },
        );
        self.send_admin(&[add]).unwrap();
        let snapshot = pda(&[b"snap", self.config.as_ref(), mint.as_ref()], &drawbridge_oracle::ID);
        self.tokens.push(Token { mint, pool, pool_token, pool_usdc, snapshot, epoch: 0 });
        self.tokens.len() - 1
    }

    pub fn args(&self, t: usize, depth_e6: u64, conc_bps: u16) -> SnapshotArgs {
        SnapshotArgs {
            mint: self.tokens[t].mint,
            epoch: self.tokens[t].epoch + 1,
            price_e12: HALF_DOLLAR,
            depth_e6,
            impact_bps: 200,
            conc_top10_bps: conc_bps,
            vol_bps: 500,
            pools_counted: 1,
            observed_slot: self.now(),
            evidence_hash: [7; 32],
        }
    }

    pub fn message(&self, a: &SnapshotArgs) -> Vec<u8> {
        message::Snapshot {
            oracle_program: drawbridge_oracle::ID.to_bytes(),
            oracle_config: self.config.to_bytes(),
            mint: a.mint.to_bytes(),
            epoch: a.epoch,
            price_e12: a.price_e12,
            depth_e6: a.depth_e6,
            impact_bps: a.impact_bps,
            conc_top10_bps: a.conc_top10_bps,
            vol_bps: a.vol_bps,
            pools_counted: a.pools_counted,
            observed_slot: a.observed_slot,
            evidence_hash: a.evidence_hash,
        }
        .encode()
        .to_vec()
    }

    pub fn submit_ix(&self, args: SnapshotArgs) -> Instruction {
        let snapshot = pda(
            &[b"snap", self.config.as_ref(), args.mint.as_ref()],
            &drawbridge_oracle::ID,
        );
        ix(
            drawbridge_oracle::ID,
            drawbridge_oracle::accounts::SubmitSnapshot {
                submitter: self.admin.pubkey(),
                config: self.config,
                registry: self.registry,
                snapshot,
                instructions: IX_SYSVAR,
                system_program: SYSTEM,
            },
            drawbridge_oracle::instruction::SubmitSnapshot { args },
        )
    }

    /// Publish a snapshot signed by the first two attestors.
    pub fn publish(&mut self, t: usize, depth_e6: u64, conc_bps: u16) -> SendResult {
        let args = self.args(t, depth_e6, conc_bps);
        let msg = self.message(&args);
        let ixs = [
            ed25519_ix(&self.attestors[0], &msg),
            ed25519_ix(&self.attestors[1], &msg),
            self.submit_ix(args),
        ];
        let r = self.send_admin(&ixs);
        if r.is_ok() {
            self.tokens[t].epoch = args.epoch;
        }
        r
    }

    // ---- vault ----

    pub fn create_vault(&mut self, policy: Policy) {
        let admin = self.admin.pubkey();
        let vault = pda(&[b"vault", admin.as_ref(), &1u64.to_le_bytes()], &drawbridge_vault::ID);
        let shares = pda(&[b"shares", vault.as_ref()], &drawbridge_vault::ID);
        let i = ix(
            drawbridge_vault::ID,
            drawbridge_vault::accounts::CreateVault {
                authority: admin,
                oracle_config: self.config,
                usdc_mint: self.usdc,
                vault,
                shares_mint: shares,
                vault_usdc: ata(&vault, &self.usdc),
                token_program: TOKEN,
                associated_token_program: ATA,
                system_program: SYSTEM,
            },
            drawbridge_vault::instruction::CreateVault {
                seed: 1,
                policy,
                guardian: self.guardian.pubkey(),
            },
        );
        self.send_admin(&[i]).unwrap();
        self.vault = vault;
        self.shares = shares;
    }

    pub fn list_token(&mut self, t: usize) -> SendResult {
        let mint = self.tokens[t].mint;
        let propose = ix(
            drawbridge_vault::ID,
            drawbridge_vault::accounts::ProposeToken {
                authority: self.admin.pubkey(),
                vault: self.vault,
                shares_mint: self.shares,
            },
            drawbridge_vault::instruction::ProposeToken { mint },
        );
        self.send_admin(&[propose])?;
        self.apply_token(t)
    }

    pub fn apply_token(&mut self, t: usize) -> SendResult {
        let mint = self.tokens[t].mint;
        let apply = ix(
            drawbridge_vault::ID,
            drawbridge_vault::accounts::ApplyToken {
                authority: self.admin.pubkey(),
                vault: self.vault,
                token_mint: mint,
                snapshot: self.tokens[t].snapshot,
                vault_token: ata(&self.vault, &mint),
                token_program: TOKEN,
                associated_token_program: ATA,
                system_program: SYSTEM,
            },
            drawbridge_vault::instruction::ApplyToken {},
        );
        self.send_admin(&[apply])
    }

    pub fn snapshots(&self) -> Vec<Pubkey> {
        let v: drawbridge_vault::Vault = self.read(&self.vault);
        v.positions.iter().map(|p| p.snapshot).collect()
    }

    pub fn vault_state(&self) -> drawbridge_vault::Vault {
        self.read(&self.vault)
    }

    pub fn deposit(&mut self, who: &Keypair, amount: u64) -> SendResult {
        let usdc = self.usdc;
        let account = ata(&who.pubkey(), &usdc);
        if self.svm.get_account(&account).is_none() {
            self.set_balance(&who.pubkey(), &usdc, amount);
        }
        let i = ix(
            drawbridge_vault::ID,
            drawbridge_vault::accounts::Deposit {
                depositor: who.pubkey(),
                vault: self.vault,
                usdc_mint: usdc,
                shares_mint: self.shares,
                vault_usdc: ata(&self.vault, &usdc),
                depositor_usdc: account,
                depositor_shares: ata(&who.pubkey(), &self.shares),
                token_program: TOKEN,
                associated_token_program: ATA,
                system_program: SYSTEM,
            },
            drawbridge_vault::instruction::Deposit { amount_e6: amount },
        );
        let i = with_remaining(i, &self.snapshots());
        self.send(&[i], &[who])
    }

    pub fn trade_accounts(&self, t: usize) -> drawbridge_vault::accounts::Trade {
        let token = &self.tokens[t];
        drawbridge_vault::accounts::Trade {
            vault: self.vault,
            usdc_mint: self.usdc,
            token_mint: token.mint,
            vault_token: ata(&self.vault, &token.mint),
            vault_usdc: ata(&self.vault, &self.usdc),
            pool: token.pool,
            pool_token: token.pool_token,
            pool_usdc: token.pool_usdc,
            swap_program: devnet_cpmm::ID,
            token_program: TOKEN,
        }
    }

    pub fn rebalance_as(&mut self, who: &Keypair, t: usize, buy: bool, amount_in: u64) -> SendResult {
        let i = ix(
            drawbridge_vault::ID,
            drawbridge_vault::accounts::Rebalance {
                authority: who.pubkey(),
                trade: self.trade_accounts(t),
            },
            drawbridge_vault::instruction::Rebalance { buy, amount_in, min_out: 0 },
        );
        let i = with_remaining(i, &self.snapshots());
        self.send(&[i], &[who])
    }

    pub fn buy(&mut self, t: usize, usdc: u64) -> SendResult {
        let admin = self.admin.insecure_clone();
        self.rebalance_as(&admin, t, true, usdc)
    }

    pub fn sell(&mut self, t: usize, amount: u64) -> SendResult {
        let admin = self.admin.insecure_clone();
        self.rebalance_as(&admin, t, false, amount)
    }

    pub fn deleverage(&mut self, caller: &Keypair, t: usize, amount: u64) -> SendResult {
        let usdc = self.usdc;
        let account = ata(&caller.pubkey(), &usdc);
        if self.svm.get_account(&account).is_none() {
            self.set_balance(&caller.pubkey(), &usdc, 0);
        }
        let i = ix(
            drawbridge_vault::ID,
            drawbridge_vault::accounts::Deleverage {
                caller: caller.pubkey(),
                trade: self.trade_accounts(t),
                caller_usdc: account,
            },
            drawbridge_vault::instruction::Deleverage { amount_in: amount },
        );
        let i = with_remaining(i, &self.snapshots());
        self.send(&[i], &[caller])
    }

    pub fn propose_policy(&mut self, policy: Policy) -> SendResult {
        let i = ix(
            drawbridge_vault::ID,
            drawbridge_vault::accounts::ProposePolicy {
                authority: self.admin.pubkey(),
                vault: self.vault,
                shares_mint: self.shares,
            },
            drawbridge_vault::instruction::ProposePolicy { policy },
        );
        self.send_admin(&[i])
    }

    pub fn apply_policy(&mut self) -> SendResult {
        let i = ix(
            drawbridge_vault::ID,
            drawbridge_vault::accounts::AuthorityOnly {
                authority: self.admin.pubkey(),
                vault: self.vault,
            },
            drawbridge_vault::instruction::ApplyPolicy {},
        );
        self.send_admin(&[i])
    }

    pub fn set_pause(&mut self, who: &Keypair, paused: bool) -> SendResult {
        let i = ix(
            drawbridge_vault::ID,
            drawbridge_vault::accounts::AuthorityOrGuardian {
                signer: who.pubkey(),
                vault: self.vault,
            },
            drawbridge_vault::instruction::SetPause { paused },
        );
        self.send(&[i], &[who])
    }

    // ---- exit queue ----

    pub fn queue(&self) -> Pubkey {
        pda(&[b"queue", self.vault.as_ref()], &drawbridge_exit_queue::ID)
    }

    pub fn epoch(&self, id: u64) -> Pubkey {
        pda(&[b"epoch", self.queue().as_ref(), &id.to_le_bytes()], &drawbridge_exit_queue::ID)
    }

    pub fn ticket(&self, owner: &Pubkey) -> Pubkey {
        pda(&[b"ticket", self.queue().as_ref(), owner.as_ref()], &drawbridge_exit_queue::ID)
    }

    pub fn current_epoch(&self) -> u64 {
        self.read::<drawbridge_exit_queue::Queue>(&self.queue()).current_epoch
    }

    pub fn init_queue(&mut self, len: u64) {
        let queue = self.queue();
        let i = ix(
            drawbridge_exit_queue::ID,
            drawbridge_exit_queue::accounts::InitQueue {
                authority: self.admin.pubkey(),
                vault: self.vault,
                shares_mint: self.shares,
                usdc_mint: self.usdc,
                queue,
                epoch: self.epoch(0),
                escrow_shares: ata(&queue, &self.shares),
                escrow_usdc: ata(&queue, &self.usdc),
                token_program: TOKEN,
                associated_token_program: ATA,
                system_program: SYSTEM,
            },
            drawbridge_exit_queue::instruction::InitQueue { epoch_len_slots: len },
        );
        self.send_admin(&[i]).unwrap();
    }

    pub fn request(&mut self, who: &Keypair, shares: u64) -> SendResult {
        let queue = self.queue();
        let i = ix(
            drawbridge_exit_queue::ID,
            drawbridge_exit_queue::accounts::RequestRedeem {
                owner: who.pubkey(),
                queue,
                epoch: self.epoch(self.current_epoch()),
                ticket: self.ticket(&who.pubkey()),
                shares_mint: self.shares,
                owner_shares: ata(&who.pubkey(), &self.shares),
                escrow_shares: ata(&queue, &self.shares),
                token_program: TOKEN,
                system_program: SYSTEM,
            },
            drawbridge_exit_queue::instruction::RequestRedeem { shares },
        );
        self.send(&[i], &[who])
    }

    pub fn cancel(&mut self, who: &Keypair) -> SendResult {
        let queue = self.queue();
        let i = ix(
            drawbridge_exit_queue::ID,
            drawbridge_exit_queue::accounts::Cancel {
                owner: who.pubkey(),
                queue,
                epoch: self.epoch(self.current_epoch()),
                ticket: self.ticket(&who.pubkey()),
                shares_mint: self.shares,
                owner_shares: ata(&who.pubkey(), &self.shares),
                escrow_shares: ata(&queue, &self.shares),
                token_program: TOKEN,
            },
            drawbridge_exit_queue::instruction::Cancel {},
        );
        self.send(&[i], &[who])
    }

    pub fn settle(&mut self) -> SendResult {
        let queue = self.queue();
        let id = self.current_epoch();
        let i = ix(
            drawbridge_exit_queue::ID,
            drawbridge_exit_queue::accounts::SettleEpoch {
                caller: self.admin.pubkey(),
                queue,
                epoch: self.epoch(id),
                next_epoch: self.epoch(id + 1),
                vault: self.vault,
                shares_mint: self.shares,
                usdc_mint: self.usdc,
                vault_usdc: ata(&self.vault, &self.usdc),
                escrow_shares: ata(&queue, &self.shares),
                escrow_usdc: ata(&queue, &self.usdc),
                vault_program: drawbridge_vault::ID,
                token_program: TOKEN,
                system_program: SYSTEM,
            },
            drawbridge_exit_queue::instruction::SettleEpoch {},
        );
        let i = with_remaining(i, &self.snapshots());
        self.send_admin(&[i])
    }

    pub fn claim(&mut self, who: &Keypair, epoch: u64) -> SendResult {
        let queue = self.queue();
        let usdc = self.usdc;
        let i = ix(
            drawbridge_exit_queue::ID,
            drawbridge_exit_queue::accounts::Claim {
                owner: who.pubkey(),
                queue,
                epoch: self.epoch(epoch),
                ticket: self.ticket(&who.pubkey()),
                usdc_mint: usdc,
                owner_usdc: ata(&who.pubkey(), &usdc),
                escrow_usdc: ata(&queue, &usdc),
                token_program: TOKEN,
            },
            drawbridge_exit_queue::instruction::Claim {},
        );
        self.send(&[i], &[who])
    }
}

#[track_caller]
pub fn expect_err(result: SendResult, name: &str) {
    match result {
        Ok(logs) => panic!("expected {name}, but the transaction succeeded:\n{}", logs.join("\n")),
        Err(e) => assert!(e.contains(name), "expected {name}, got:\n{e}"),
    }
}
