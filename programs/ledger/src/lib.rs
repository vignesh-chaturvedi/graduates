//! Graduates ledger.
//!
//! Classes: the oracle opens each class with its slate hash and its open and lock times,
//! and settles it 24 hours after it opens by writing which cards survived.
//!
//! Seals: before a class locks, a player writes the SHA-256 of their signed lock message.
//! That timestamps the calls on Solana without revealing them; anyone can later check a
//! published lock message against its seal.
//!
//! Every account starts with a 1-byte discriminator and a 1-byte version. Fields are stored
//! as little-endian byte ranges, so nothing depends on struct layout or alignment.

use pinocchio::{
    cpi::{Seed, Signer},
    entrypoint,
    error::ProgramError,
    sysvars::{clock::Clock, Sysvar},
    AccountView, Address, ProgramResult,
};
use pinocchio_system::instructions::CreateAccount;

/// HiSGzWS9xzccUCWNtL1AXoLNepDuqd5Xb6CToEqbjXgs
pub const ID: Address = Address::new_from_array([
    248, 88, 98, 34, 87, 165, 163, 164, 82, 165, 192, 96, 164, 177, 152, 55, 216, 188, 183, 195,
    82, 64, 181, 81, 16, 213, 89, 68, 10, 116, 184, 48,
]);

/// CvipZoidrT66fhw68PsmyZGcMdS3tsY18dbv163e9Wuh: the only key that may create the config or
/// change the oracle. It is also the program's upgrade authority.
pub const ADMIN: Address = Address::new_from_array([
    177, 51, 160, 13, 111, 99, 227, 153, 46, 210, 244, 71, 152, 52, 225, 132, 164, 59, 221, 96,
    85, 54, 126, 106, 92, 58, 76, 21, 64, 94, 153, 20,
]);

pub const CONFIG_SEED: &[u8] = b"config";
pub const CLASS_SEED: &[u8] = b"class";
pub const SEAL_SEED: &[u8] = b"seal";

pub const VERSION: u8 = 1;
/// A class settles 24 hours after it opens.
pub const SETTLE_AFTER_SECS: i64 = 24 * 60 * 60;
/// Seals can be closed (rent refunded) 7 days after the class could settle.
pub const CLOSE_SEAL_AFTER_SECS: i64 = 8 * 24 * 60 * 60;
/// Five cards per class: one bit each.
pub const CARD_MASK: u8 = 0b1_1111;

/// Instruction tags (first byte of instruction data).
pub mod ix {
    pub const INIT_CONFIG: u8 = 0;
    pub const OPEN_CLASS: u8 = 1;
    pub const SEAL: u8 = 2;
    pub const SETTLE_CLASS: u8 = 3;
    pub const CLOSE_SEAL: u8 = 4;
    pub const SET_ORACLE: u8 = 5;
}

/// Config: [disc, version, oracle (32), bump]
pub mod config {
    pub const DISC: u8 = 1;
    pub const ORACLE: usize = 2;
    pub const BUMP: usize = 34;
    pub const LEN: usize = 35;
}

/// Class: [disc, version, class_id u32, slate_hash (32), opens_at i64, locks_at i64,
/// outcomes, void_mask, settled, bump]
pub mod class {
    pub const DISC: u8 = 2;
    pub const ID: usize = 2;
    pub const SLATE_HASH: usize = 6;
    pub const OPENS_AT: usize = 38;
    pub const LOCKS_AT: usize = 46;
    pub const OUTCOMES: usize = 54;
    pub const VOID_MASK: usize = 55;
    pub const SETTLED: usize = 56;
    pub const BUMP: usize = 57;
    pub const LEN: usize = 58;
}

/// Seal: [disc, version, player (32), class_id u32, lock_hash (32), sealed_at i64, bump]
pub mod seal {
    pub const DISC: u8 = 3;
    pub const PLAYER: usize = 2;
    pub const CLASS_ID: usize = 34;
    pub const LOCK_HASH: usize = 38;
    pub const SEALED_AT: usize = 70;
    pub const BUMP: usize = 78;
    pub const LEN: usize = 79;
}

/// Custom error codes, returned as `ProgramError::Custom(code)`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum LedgerError {
    NotAdmin = 0,
    NotOracle = 1,
    BadAddress = 2,
    AlreadyInitialized = 3,
    InvalidTimes = 4,
    SealWindowClosed = 5,
    AlreadySettled = 6,
    TooEarlyToSettle = 7,
    InvalidOutcomes = 8,
    NotSettled = 9,
    TooEarlyToClose = 10,
    WrongAccount = 11,
    BadAccountData = 12,
}

impl From<LedgerError> for ProgramError {
    fn from(e: LedgerError) -> Self {
        ProgramError::Custom(e as u32)
    }
}

entrypoint!(process_instruction);

pub fn process_instruction(program_id: &Address, accounts: &mut [AccountView], data: &[u8]) -> ProgramResult {
    let (tag, args) = data.split_first().ok_or(ProgramError::InvalidInstructionData)?;
    match *tag {
        ix::INIT_CONFIG => init_config(program_id, accounts, args),
        ix::OPEN_CLASS => open_class(program_id, accounts, args),
        ix::SEAL => seal_calls(program_id, accounts, args),
        ix::SETTLE_CLASS => settle_class(program_id, accounts, args),
        ix::CLOSE_SEAL => close_seal(program_id, accounts, args),
        ix::SET_ORACLE => set_oracle(program_id, accounts, args),
        _ => Err(ProgramError::InvalidInstructionData),
    }
}

// ---- helpers ----

fn read_u32(d: &[u8], at: usize) -> u32 {
    let mut b = [0u8; 4];
    b.copy_from_slice(&d[at..at + 4]);
    u32::from_le_bytes(b)
}

fn read_i64(d: &[u8], at: usize) -> i64 {
    let mut b = [0u8; 8];
    b.copy_from_slice(&d[at..at + 8]);
    i64::from_le_bytes(b)
}

fn key_bytes(a: &AccountView) -> [u8; 32] {
    let mut b = [0u8; 32];
    b.copy_from_slice(a.address().as_ref());
    b
}

fn require_signer(a: &AccountView) -> ProgramResult {
    if a.is_signer() {
        Ok(())
    } else {
        Err(ProgramError::MissingRequiredSignature)
    }
}

fn require_system_program(a: &AccountView) -> ProgramResult {
    if a.address() == &pinocchio_system::ID {
        Ok(())
    } else {
        Err(ProgramError::IncorrectProgramId)
    }
}

fn require_uninitialized(program_id: &Address, a: &AccountView) -> ProgramResult {
    if a.is_data_empty() && !a.owned_by(program_id) {
        Ok(())
    } else {
        Err(LedgerError::AlreadyInitialized.into())
    }
}

fn create_pda(payer: &AccountView, target: &AccountView, space: usize, program_id: &Address, seeds: &[Seed]) -> ProgramResult {
    CreateAccount::with_minimum_balance(payer, target, space as u64, program_id, None)?
        .invoke_signed(&[Signer::from(seeds)])
}

/// Validates the config account and returns the oracle's address.
fn load_oracle(program_id: &Address, config_acc: &AccountView) -> Result<Address, ProgramError> {
    if !config_acc.owned_by(program_id) {
        return Err(LedgerError::WrongAccount.into());
    }
    let d = config_acc.try_borrow()?;
    if d.len() != config::LEN || d[0] != config::DISC {
        return Err(LedgerError::BadAccountData.into());
    }
    let expected = Address::create_program_address(&[CONFIG_SEED, &[d[config::BUMP]]], program_id)
        .map_err(|_| ProgramError::InvalidSeeds)?;
    if config_acc.address() != &expected {
        return Err(LedgerError::BadAddress.into());
    }
    let mut oracle = [0u8; 32];
    oracle.copy_from_slice(&d[config::ORACLE..config::ORACLE + 32]);
    Ok(Address::new_from_array(oracle))
}

struct ClassView {
    opens_at: i64,
    locks_at: i64,
    settled: bool,
}

/// Validates a class account for `class_id` and returns its times and state.
fn load_class(program_id: &Address, class_acc: &AccountView, class_id: u32) -> Result<ClassView, ProgramError> {
    if !class_acc.owned_by(program_id) {
        return Err(LedgerError::WrongAccount.into());
    }
    let d = class_acc.try_borrow()?;
    if d.len() != class::LEN || d[0] != class::DISC {
        return Err(LedgerError::BadAccountData.into());
    }
    if read_u32(&d, class::ID) != class_id {
        return Err(LedgerError::WrongAccount.into());
    }
    let id_le = class_id.to_le_bytes();
    let expected = Address::create_program_address(&[CLASS_SEED, &id_le, &[d[class::BUMP]]], program_id)
        .map_err(|_| ProgramError::InvalidSeeds)?;
    if class_acc.address() != &expected {
        return Err(LedgerError::BadAddress.into());
    }
    Ok(ClassView {
        opens_at: read_i64(&d, class::OPENS_AT),
        locks_at: read_i64(&d, class::LOCKS_AT),
        settled: d[class::SETTLED] == 1,
    })
}

// ---- instructions ----

/// Accounts: [admin (signer, writable), config (writable), system program]
/// Data: oracle (32)
fn init_config(program_id: &Address, accounts: &mut [AccountView], args: &[u8]) -> ProgramResult {
    let [admin, config_acc, system, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    require_signer(admin)?;
    if admin.address() != &ADMIN {
        return Err(LedgerError::NotAdmin.into());
    }
    require_system_program(system)?;
    if args.len() != 32 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let (expected, bump) = Address::find_program_address(&[CONFIG_SEED], program_id);
    if config_acc.address() != &expected {
        return Err(LedgerError::BadAddress.into());
    }
    require_uninitialized(program_id, config_acc)?;

    let bump_seed = [bump];
    let seeds = [Seed::from(CONFIG_SEED), Seed::from(&bump_seed)];
    create_pda(admin, config_acc, config::LEN, program_id, &seeds)?;

    let mut d = config_acc.try_borrow_mut()?;
    d[0] = config::DISC;
    d[1] = VERSION;
    d[config::ORACLE..config::ORACLE + 32].copy_from_slice(args);
    d[config::BUMP] = bump;
    Ok(())
}

/// Accounts: [oracle (signer, writable), config, class (writable), system program]
/// Data: class_id u32, slate_hash (32), opens_at i64, locks_at i64
fn open_class(program_id: &Address, accounts: &mut [AccountView], args: &[u8]) -> ProgramResult {
    let [oracle, config_acc, class_acc, system, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    require_signer(oracle)?;
    require_system_program(system)?;
    if args.len() != 52 {
        return Err(ProgramError::InvalidInstructionData);
    }
    if oracle.address() != &load_oracle(program_id, config_acc)? {
        return Err(LedgerError::NotOracle.into());
    }
    let class_id = read_u32(args, 0);
    let opens_at = read_i64(args, 36);
    let locks_at = read_i64(args, 44);
    if locks_at <= opens_at {
        return Err(LedgerError::InvalidTimes.into());
    }
    let id_le = class_id.to_le_bytes();
    let (expected, bump) = Address::find_program_address(&[CLASS_SEED, &id_le], program_id);
    if class_acc.address() != &expected {
        return Err(LedgerError::BadAddress.into());
    }
    require_uninitialized(program_id, class_acc)?;

    let bump_seed = [bump];
    let seeds = [Seed::from(CLASS_SEED), Seed::from(&id_le), Seed::from(&bump_seed)];
    create_pda(oracle, class_acc, class::LEN, program_id, &seeds)?;

    let mut d = class_acc.try_borrow_mut()?;
    d[0] = class::DISC;
    d[1] = VERSION;
    d[class::ID..class::ID + 4].copy_from_slice(&id_le);
    d[class::SLATE_HASH..class::SLATE_HASH + 32].copy_from_slice(&args[4..36]);
    d[class::OPENS_AT..class::OPENS_AT + 8].copy_from_slice(&args[36..44]);
    d[class::LOCKS_AT..class::LOCKS_AT + 8].copy_from_slice(&args[44..52]);
    d[class::OUTCOMES] = 0;
    d[class::VOID_MASK] = 0;
    d[class::SETTLED] = 0;
    d[class::BUMP] = bump;
    Ok(())
}

/// Accounts: [player (signer, writable), class, seal (writable), system program]
/// Data: class_id u32, lock_hash (32)
fn seal_calls(program_id: &Address, accounts: &mut [AccountView], args: &[u8]) -> ProgramResult {
    let [player, class_acc, seal_acc, system, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    require_signer(player)?;
    require_system_program(system)?;
    if args.len() != 36 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let class_id = read_u32(args, 0);
    let view = load_class(program_id, class_acc, class_id)?;
    let now = Clock::get()?.unix_timestamp;
    if now < view.opens_at || now >= view.locks_at {
        return Err(LedgerError::SealWindowClosed.into());
    }

    let player_key = key_bytes(player);
    let id_le = class_id.to_le_bytes();
    let (expected, bump) = Address::find_program_address(&[SEAL_SEED, &id_le, &player_key], program_id);
    if seal_acc.address() != &expected {
        return Err(LedgerError::BadAddress.into());
    }
    require_uninitialized(program_id, seal_acc)?;

    let bump_seed = [bump];
    let seeds = [
        Seed::from(SEAL_SEED),
        Seed::from(&id_le),
        Seed::from(&player_key),
        Seed::from(&bump_seed),
    ];
    create_pda(player, seal_acc, seal::LEN, program_id, &seeds)?;

    let mut d = seal_acc.try_borrow_mut()?;
    d[0] = seal::DISC;
    d[1] = VERSION;
    d[seal::PLAYER..seal::PLAYER + 32].copy_from_slice(&player_key);
    d[seal::CLASS_ID..seal::CLASS_ID + 4].copy_from_slice(&id_le);
    d[seal::LOCK_HASH..seal::LOCK_HASH + 32].copy_from_slice(&args[4..36]);
    d[seal::SEALED_AT..seal::SEALED_AT + 8].copy_from_slice(&now.to_le_bytes());
    d[seal::BUMP] = bump;
    Ok(())
}

/// Accounts: [oracle (signer), config, class (writable)]
/// Data: class_id u32, outcomes u8 (bit set = survived), void_mask u8 (bit set = void)
fn settle_class(program_id: &Address, accounts: &mut [AccountView], args: &[u8]) -> ProgramResult {
    let [oracle, config_acc, class_acc, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    require_signer(oracle)?;
    if args.len() != 6 {
        return Err(ProgramError::InvalidInstructionData);
    }
    if oracle.address() != &load_oracle(program_id, config_acc)? {
        return Err(LedgerError::NotOracle.into());
    }
    let class_id = read_u32(args, 0);
    let (outcomes, void_mask) = (args[4], args[5]);
    let view = load_class(program_id, class_acc, class_id)?;
    if view.settled {
        return Err(LedgerError::AlreadySettled.into());
    }
    let now = Clock::get()?.unix_timestamp;
    if now < view.opens_at.saturating_add(SETTLE_AFTER_SECS) {
        return Err(LedgerError::TooEarlyToSettle.into());
    }
    if outcomes & !CARD_MASK != 0 || void_mask & !CARD_MASK != 0 || outcomes & void_mask != 0 {
        return Err(LedgerError::InvalidOutcomes.into());
    }
    let mut d = class_acc.try_borrow_mut()?;
    d[class::OUTCOMES] = outcomes;
    d[class::VOID_MASK] = void_mask;
    d[class::SETTLED] = 1;
    Ok(())
}

/// Accounts: [player (signer, writable), class, seal (writable)]
/// Data: class_id u32
fn close_seal(program_id: &Address, accounts: &mut [AccountView], args: &[u8]) -> ProgramResult {
    let [player, class_acc, seal_acc, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    require_signer(player)?;
    if args.len() != 4 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let class_id = read_u32(args, 0);
    let view = load_class(program_id, class_acc, class_id)?;
    if !view.settled {
        return Err(LedgerError::NotSettled.into());
    }
    let now = Clock::get()?.unix_timestamp;
    if now < view.opens_at.saturating_add(CLOSE_SEAL_AFTER_SECS) {
        return Err(LedgerError::TooEarlyToClose.into());
    }
    if !seal_acc.owned_by(program_id) {
        return Err(LedgerError::WrongAccount.into());
    }
    {
        let d = seal_acc.try_borrow()?;
        if d.len() != seal::LEN || d[0] != seal::DISC {
            return Err(LedgerError::BadAccountData.into());
        }
        if d[seal::PLAYER..seal::PLAYER + 32] != key_bytes(player) || read_u32(&d, seal::CLASS_ID) != class_id {
            return Err(LedgerError::WrongAccount.into());
        }
    }
    let refund = seal_acc.lamports();
    let total = player.lamports().checked_add(refund).ok_or(ProgramError::ArithmeticOverflow)?;
    player.set_lamports(total);
    seal_acc.close()
}

/// Accounts: [admin (signer), config (writable)]
/// Data: new oracle (32)
fn set_oracle(program_id: &Address, accounts: &mut [AccountView], args: &[u8]) -> ProgramResult {
    let [admin, config_acc, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    require_signer(admin)?;
    if admin.address() != &ADMIN {
        return Err(LedgerError::NotAdmin.into());
    }
    if args.len() != 32 {
        return Err(ProgramError::InvalidInstructionData);
    }
    load_oracle(program_id, config_acc)?;
    let mut d = config_acc.try_borrow_mut()?;
    d[config::ORACLE..config::ORACLE + 32].copy_from_slice(args);
    Ok(())
}
