# Graduates ledger

A small Pinocchio program that puts the game's two promises on Solana:

1. **Classes are fixed in advance.** When a class opens, the oracle writes the slate hash (SHA-256 of the class number, its five sorted mints and its open time), the open time and the lock time. Twenty-four hours later it writes which cards survived.
2. **Calls are made before the outcome.** Before a class locks, a player writes the SHA-256 of their signed lock message. The calls stay private, but anyone can later hash the published lock message and compare it with the seal, whose timestamp comes from the cluster clock.

Program ID (devnet): [`HiSGzWS9xzccUCWNtL1AXoLNepDuqd5Xb6CToEqbjXgs`](https://explorer.solana.com/address/HiSGzWS9xzccUCWNtL1AXoLNepDuqd5Xb6CToEqbjXgs?cluster=devnet), deployed 9 Dec 2026 with the admin as upgrade authority. Config: [`HepNktTnv1Y5zZdsmp5kLmMi58G67y3r9FXBQDQjUZY6`](https://explorer.solana.com/address/HepNktTnv1Y5zZdsmp5kLmMi58G67y3r9FXBQDQjUZY6?cluster=devnet).

## Accounts

Every account starts with a 1-byte discriminator and a 1-byte version. Fields are little-endian byte ranges.

| Account | Seeds | Layout | Bytes |
|---|---|---|---|
| Config | `"config"` | disc, version, oracle (32), bump | 35 |
| Class | `"class"`, class id (u32 LE) | disc, version, class id (u32), slate hash (32), opens_at (i64), locks_at (i64), outcomes (u8 bitmask), void mask (u8), settled (u8), bump | 58 |
| Seal | `"seal"`, class id (u32 LE), player | disc, version, player (32), class id (u32), lock hash (32), sealed_at (i64), bump | 79 |

## Instructions

The first byte of instruction data is the tag.

| Tag | Instruction | Signer | Accounts | Data | Rules |
|---|---|---|---|---|---|
| 0 | init_config | Admin | admin (w), config (w), system program | oracle (32) | Admin only, once |
| 1 | open_class | Oracle | oracle (w), config, class (w), system program | class id u32, slate hash (32), opens_at i64, locks_at i64 | Oracle only; locks_at after opens_at; once per class |
| 2 | seal | Player | player (w), class, seal (w), system program | class id u32, lock hash (32) | Only from opens_at until locks_at; once per player per class |
| 3 | settle_class | Oracle | oracle, config, class (w) | class id u32, outcomes u8, void mask u8 | Oracle only; 24 hours after opens_at; five bits each, no overlap; once |
| 4 | close_seal | Player | player (w), class, seal (w) | class id u32 | Class settled and 8 days past opens_at; refunds the seal's rent to its player |
| 5 | set_oracle | Admin | admin, config (w) | new oracle (32) | Admin only |

Outcome bits: bit *i* set means card *i* survived; a void bit means the card could not be settled and scores nothing.

## Errors

`ProgramError::Custom(n)`: 0 NotAdmin, 1 NotOracle, 2 BadAddress, 3 AlreadyInitialized, 4 InvalidTimes, 5 SealWindowClosed, 6 AlreadySettled, 7 TooEarlyToSettle, 8 InvalidOutcomes, 9 NotSettled, 10 TooEarlyToClose, 11 WrongAccount, 12 BadAccountData.

## Keys

| Key | Address | Held by |
|---|---|---|
| Program | `HiSGzWS9xzccUCWNtL1AXoLNepDuqd5Xb6CToEqbjXgs` | Lead, offline |
| Admin and upgrade authority | `CvipZoidrT66fhw68PsmyZGcMdS3tsY18dbv163e9Wuh` | Lead, offline |
| Oracle | `687S1WrRfohrHzFeum3W8WXXiqiWShzQBqWZY7bnd9We` (rotatable with set_oracle) | The API Worker, as a secret |

Keypair files never go in git.

## Build and test

```bash
cargo build-sbf
SBF_OUT_DIR=$PWD/target/deploy cargo +1.99.1 test
```

Mollusk 0.18.1 needs Rust 1.99.1 and the 4.4 runtime crates, which `Cargo.toml` pins for tests only.

The tests run each instruction in Mollusk against the built program, covering admin and oracle checks, PDA checks, the seal window, settlement timing and rules, rent refunds and oracle rotation.

On devnet, `npm run ledger:smoke` in `services/api` drives the deployed program through the Worker's own instruction builders: it opens two throwaway classes (ids above 1,000,000), seals one from a fresh wallet, settles the other, and checks every account. `npm run ledger -- status` shows the config and balances. All transactions are v1, with compute and loaded-data limits measured by simulation.
