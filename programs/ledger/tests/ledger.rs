//! Mollusk tests for the Graduates ledger. Run with:
//!   cargo build-sbf && SBF_OUT_DIR=$PWD/target/deploy cargo test

use std::collections::HashMap;

use graduates_ledger::{class, config, ix, seal, LedgerError, ADMIN, CLOSE_SEAL_AFTER_SECS, ID, SETTLE_AFTER_SECS};
use mollusk_svm::{program::keyed_account_for_system_program, result::ProgramResult, Mollusk};
use pinocchio::error::ProgramError;
use solana_account::Account;
use solana_instruction::{AccountMeta, Instruction};
use solana_pubkey::Pubkey;

const SOL: u64 = 1_000_000_000;
const T0: i64 = 1_796_000_000;
const LOCKS_AT: i64 = T0 + 12 * 3600;

struct World {
    m: Mollusk,
    accounts: HashMap<Pubkey, Account>,
    system: Pubkey,
}

impl World {
    fn new() -> Self {
        let m = Mollusk::new(&ID, "graduates_ledger");
        let (system, system_account) = keyed_account_for_system_program();
        let mut accounts = HashMap::new();
        accounts.insert(system, system_account);
        Self { m, accounts, system }
    }

    fn fund(&mut self, key: Pubkey) {
        self.accounts.insert(key, Account::new(10 * SOL, 0, &self.system));
    }

    fn at(&mut self, unix_timestamp: i64) {
        self.m.sysvars_mut().clock.unix_timestamp = unix_timestamp;
    }

    fn run(&mut self, instruction: &Instruction) -> ProgramResult {
        let accounts: Vec<(Pubkey, Account)> = instruction
            .accounts
            .iter()
            .map(|meta| (meta.pubkey, self.accounts.get(&meta.pubkey).cloned().unwrap_or_default()))
            .collect();
        let result = self.m.process_instruction(instruction, &accounts);
        if result.program_result.is_ok() {
            for (key, account) in result.resulting_accounts {
                self.accounts.insert(key, account);
            }
        }
        result.program_result
    }

    fn data(&self, key: &Pubkey) -> Vec<u8> {
        self.accounts.get(key).map(|a| a.data.clone()).unwrap_or_default()
    }

    fn lamports(&self, key: &Pubkey) -> u64 {
        self.accounts.get(key).map(|a| a.lamports).unwrap_or_default()
    }
}

fn pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &ID).0
}
fn config_pda() -> Pubkey {
    pda(&[b"config"])
}
fn class_pda(id: u32) -> Pubkey {
    pda(&[b"class", &id.to_le_bytes()])
}
fn seal_pda(id: u32, player: &Pubkey) -> Pubkey {
    pda(&[b"seal", &id.to_le_bytes(), player.as_ref()])
}

fn init_config(admin: Pubkey, oracle: Pubkey, system: Pubkey) -> Instruction {
    let mut data = vec![ix::INIT_CONFIG];
    data.extend_from_slice(oracle.as_ref());
    Instruction {
        program_id: ID,
        accounts: vec![AccountMeta::new(admin, true), AccountMeta::new(config_pda(), false), AccountMeta::new_readonly(system, false)],
        data,
    }
}

fn open_class(oracle: Pubkey, id: u32, class_account: Pubkey, system: Pubkey) -> Instruction {
    let mut data = vec![ix::OPEN_CLASS];
    data.extend_from_slice(&id.to_le_bytes());
    data.extend_from_slice(&[7u8; 32]);
    data.extend_from_slice(&T0.to_le_bytes());
    data.extend_from_slice(&LOCKS_AT.to_le_bytes());
    Instruction {
        program_id: ID,
        accounts: vec![
            AccountMeta::new(oracle, true),
            AccountMeta::new_readonly(config_pda(), false),
            AccountMeta::new(class_account, false),
            AccountMeta::new_readonly(system, false),
        ],
        data,
    }
}

fn seal_ix(player: Pubkey, id: u32, system: Pubkey) -> Instruction {
    let mut data = vec![ix::SEAL];
    data.extend_from_slice(&id.to_le_bytes());
    data.extend_from_slice(&[9u8; 32]);
    Instruction {
        program_id: ID,
        accounts: vec![
            AccountMeta::new(player, true),
            AccountMeta::new_readonly(class_pda(id), false),
            AccountMeta::new(seal_pda(id, &player), false),
            AccountMeta::new_readonly(system, false),
        ],
        data,
    }
}

fn settle(oracle: Pubkey, id: u32, outcomes: u8, void_mask: u8) -> Instruction {
    let mut data = vec![ix::SETTLE_CLASS];
    data.extend_from_slice(&id.to_le_bytes());
    data.push(outcomes);
    data.push(void_mask);
    Instruction {
        program_id: ID,
        accounts: vec![AccountMeta::new_readonly(oracle, true), AccountMeta::new_readonly(config_pda(), false), AccountMeta::new(class_pda(id), false)],
        data,
    }
}

fn close_seal(player: Pubkey, id: u32) -> Instruction {
    let mut data = vec![ix::CLOSE_SEAL];
    data.extend_from_slice(&id.to_le_bytes());
    Instruction {
        program_id: ID,
        accounts: vec![AccountMeta::new(player, true), AccountMeta::new_readonly(class_pda(id), false), AccountMeta::new(seal_pda(id, &player), false)],
        data,
    }
}

fn set_oracle(admin: Pubkey, oracle: Pubkey) -> Instruction {
    let mut data = vec![ix::SET_ORACLE];
    data.extend_from_slice(oracle.as_ref());
    Instruction { program_id: ID, accounts: vec![AccountMeta::new_readonly(admin, true), AccountMeta::new(config_pda(), false)], data }
}

fn fails_with(result: ProgramResult, error: LedgerError) {
    assert!(
        matches!(result, ProgramResult::Failure(ProgramError::Custom(code)) if code == error as u32),
        "expected {error:?}, got {result:?}"
    );
}

fn setup() -> (World, Pubkey) {
    let mut w = World::new();
    let oracle = Pubkey::new_unique();
    w.fund(ADMIN);
    w.fund(oracle);
    w.at(T0 - 600);
    let sys = w.system;
    assert!(w.run(&init_config(ADMIN, oracle, sys)).is_ok());
    (w, oracle)
}

#[test]
fn only_the_admin_can_create_the_config() {
    let mut w = World::new();
    let stranger = Pubkey::new_unique();
    w.fund(stranger);
    let sys = w.system;
    fails_with(w.run(&init_config(stranger, Pubkey::new_unique(), sys)), LedgerError::NotAdmin);
}

#[test]
fn config_stores_the_oracle_and_cannot_be_created_twice() {
    let (mut w, oracle) = setup();
    let d = w.data(&config_pda());
    assert_eq!(d.len(), config::LEN);
    assert_eq!(d[0], config::DISC);
    assert_eq!(&d[config::ORACLE..config::ORACLE + 32], oracle.as_ref());
    let sys = w.system;
    fails_with(w.run(&init_config(ADMIN, oracle, sys)), LedgerError::AlreadyInitialized);
}

#[test]
fn only_the_oracle_opens_classes_at_the_right_address() {
    let (mut w, oracle) = setup();
    let stranger = Pubkey::new_unique();
    w.fund(stranger);
    let sys = w.system;
    fails_with(w.run(&open_class(stranger, 14, class_pda(14), sys)), LedgerError::NotOracle);
    fails_with(w.run(&open_class(oracle, 14, class_pda(15), sys)), LedgerError::BadAddress);
    assert!(w.run(&open_class(oracle, 14, class_pda(14), sys)).is_ok());
    let d = w.data(&class_pda(14));
    assert_eq!(d.len(), class::LEN);
    assert_eq!(d[0], class::DISC);
    assert_eq!(&d[class::ID..class::ID + 4], &14u32.to_le_bytes());
    assert_eq!(&d[class::SLATE_HASH..class::SLATE_HASH + 32], &[7u8; 32]);
    assert_eq!(&d[class::OPENS_AT..class::OPENS_AT + 8], &T0.to_le_bytes());
    assert_eq!(&d[class::LOCKS_AT..class::LOCKS_AT + 8], &LOCKS_AT.to_le_bytes());
    fails_with(w.run(&open_class(oracle, 14, class_pda(14), sys)), LedgerError::AlreadyInitialized);
}

#[test]
fn seals_only_inside_the_lock_window_and_only_once() {
    let (mut w, oracle) = setup();
    let player = Pubkey::new_unique();
    w.fund(player);
    let sys = w.system;
    assert!(w.run(&open_class(oracle, 14, class_pda(14), sys)).is_ok());

    w.at(T0 - 1);
    fails_with(w.run(&seal_ix(player, 14, sys)), LedgerError::SealWindowClosed);

    w.at(T0 + 60);
    assert!(w.run(&seal_ix(player, 14, sys)).is_ok());
    let d = w.data(&seal_pda(14, &player));
    assert_eq!(d.len(), seal::LEN);
    assert_eq!(d[0], seal::DISC);
    assert_eq!(&d[seal::PLAYER..seal::PLAYER + 32], player.as_ref());
    assert_eq!(&d[seal::LOCK_HASH..seal::LOCK_HASH + 32], &[9u8; 32]);
    assert_eq!(&d[seal::SEALED_AT..seal::SEALED_AT + 8], &(T0 + 60).to_le_bytes());
    fails_with(w.run(&seal_ix(player, 14, sys)), LedgerError::AlreadyInitialized);

    let late = Pubkey::new_unique();
    w.fund(late);
    w.at(LOCKS_AT);
    fails_with(w.run(&seal_ix(late, 14, sys)), LedgerError::SealWindowClosed);
}

#[test]
fn settles_once_after_24_hours_with_valid_outcomes() {
    let (mut w, oracle) = setup();
    let sys = w.system;
    assert!(w.run(&open_class(oracle, 14, class_pda(14), sys)).is_ok());

    w.at(T0 + SETTLE_AFTER_SECS - 1);
    fails_with(w.run(&settle(oracle, 14, 0b10110, 0)), LedgerError::TooEarlyToSettle);

    w.at(T0 + SETTLE_AFTER_SECS);
    fails_with(w.run(&settle(oracle, 14, 0b100000, 0)), LedgerError::InvalidOutcomes);
    fails_with(w.run(&settle(oracle, 14, 0b00011, 0b00001)), LedgerError::InvalidOutcomes);
    let stranger = Pubkey::new_unique();
    w.fund(stranger);
    fails_with(w.run(&settle(stranger, 14, 0b10110, 0)), LedgerError::NotOracle);

    assert!(w.run(&settle(oracle, 14, 0b10110, 0b00001)).is_ok());
    let d = w.data(&class_pda(14));
    assert_eq!(d[class::OUTCOMES], 0b10110);
    assert_eq!(d[class::VOID_MASK], 0b00001);
    assert_eq!(d[class::SETTLED], 1);
    fails_with(w.run(&settle(oracle, 14, 0b10110, 0)), LedgerError::AlreadySettled);
}

#[test]
fn closing_a_seal_refunds_its_rent_after_a_week() {
    let (mut w, oracle) = setup();
    let player = Pubkey::new_unique();
    w.fund(player);
    let sys = w.system;
    assert!(w.run(&open_class(oracle, 14, class_pda(14), sys)).is_ok());
    w.at(T0 + 60);
    assert!(w.run(&seal_ix(player, 14, sys)).is_ok());
    let rent = w.lamports(&seal_pda(14, &player));
    assert!(rent > 0);

    w.at(T0 + SETTLE_AFTER_SECS);
    fails_with(w.run(&close_seal(player, 14)), LedgerError::NotSettled);
    assert!(w.run(&settle(oracle, 14, 0b11111, 0)).is_ok());
    fails_with(w.run(&close_seal(player, 14)), LedgerError::TooEarlyToClose);

    w.at(T0 + CLOSE_SEAL_AFTER_SECS);
    let before = w.lamports(&player);
    assert!(w.run(&close_seal(player, 14)).is_ok());
    assert_eq!(w.lamports(&player), before + rent);
    assert_eq!(w.lamports(&seal_pda(14, &player)), 0);
}

#[test]
fn the_admin_can_rotate_the_oracle() {
    let (mut w, old_oracle) = setup();
    let new_oracle = Pubkey::new_unique();
    w.fund(new_oracle);
    let sys = w.system;
    fails_with(w.run(&set_oracle(old_oracle, new_oracle)), LedgerError::NotAdmin);
    assert!(w.run(&set_oracle(ADMIN, new_oracle)).is_ok());
    fails_with(w.run(&open_class(old_oracle, 20, class_pda(20), sys)), LedgerError::NotOracle);
    assert!(w.run(&open_class(new_oracle, 20, class_pda(20), sys)).is_ok());
}
