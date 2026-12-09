# Graduates API

A Cloudflare Worker for Graduates. It records every token that graduates from a Solana launchpad bonding curve, runs the classes (build the slate, open, settle, score), settles practice cards, and serves the app. The rules live in [`packages/shared`](../../packages/shared), shared with the app.

## How it records

| Part | What it does |
|---|---|
| Recorder (Durable Object) | Holds CoinGecko's OnchainNewToken WebSocket, filtered to Solana `launchpad_graduated` events, and runs a 30-second alarm loop. It reconnects with backoff, and treats 90 seconds without a frame as a dead socket. |
| First-hour snapshot | About every 3 minutes, for graduates between 1 and 3 hours old: the destination pool's price, liquidity and first-hour flow for all of them (one batched call), and Token Info (GT Score and sub-scores, holders, top-10 share, developer holding, mint and freeze authority) for those with at least $3,000 of liquidity and 10 unique traders in the hour. The rest are stored as `grad1h_thin`. These values change and cannot be fetched for the past. |
| Safety net | Every 5 minutes, the pool megafilter lists the newest pools on PumpSwap, Meteora DAMM v2, Raydium and Meteora, and `tokens/multi` confirms graduation from `launchpad_details`. On a plan without the megafilter it falls back to `new_pools`. |
| Cron | `*/5 * * * *` wakes the Recorder if it was ever evicted, and restarts it if it still runs a version uploaded before the Worker's (a deploy can bring it back on the previous one). `/v1/health` shows both versions. |

## How it runs classes

Each 30-second tick runs at most one class job, before the recorder's own jobs:

| Job | When | What it does |
|---|---|---|
| Build the slate | 15 minutes before T0 (00:45 and 12:45 UTC) | Candidates graduated 12 hours to 1 hour before T0 with a first-hour snapshot, not hidden or NSFW, unused for 7 days. Their pools are read live (`pools/multi`) and filtered by tier: $5,000 liquidity and 25 unique traders in the last hour, relaxing to $3,000 and 10, then to a 24-hour window. Fresh Token Info gives GT Scores, and `pickSlate` takes two at 75 or more, two below and the one closest to 75, shuffled by class number. The slate hash is stored. If no tier has five, the class is skipped. |
| Open | T0 (01:00 and 13:00 UTC) | Reads the five pools, Token Info and top holders, freezes the evidence on each card, sets the House call from the GT Score at T0, and records the T0 price and liquidity. Retries every minute for 30 minutes if CoinGecko fails. |
| Settle | T0 + 24 h + 3 min | 5-minute candles from T0 to T0 + 24 h (`ohlcv/minute`, priced in the token) and liquidity removals (`liquidity_events`, PumpSwap and Meteora DAMM v2) decide each card with `decideOutcome`. Missing prices retry every 5 minutes for 2 hours, then the card is void. Every lock is scored. |
| Practice | Ticks with nothing else to do | Each viable graduate settles 24 hours after its first-hour snapshot, with that snapshot as T0, in batches of six. |
| Ledger | Every tick without a class job | With `ORACLE_KEYPAIR` set, reads each class account on devnet and sends what is missing: `open_class` once the class opens, `settle_class` once it settles. A dropped transaction is sent again; a mismatch is recorded in `chain_error`. |
| Seal sweep | Ticks with no ledger work | Two minutes after a class locks, no more seals can land, so every lock the app never confirmed (it closed, or the RPC failed) has its Seal account read once, 50 at a time. A seal matching the lock is recorded with the transaction that created it. |

Data lives in D1: `migrations/0001_recorder.sql` (`graduates`, `snapshots`, `usage`, `recorder_log`), `migrations/0002_rounds.sql` (`classes`, `class_cards`, `practice_cards`, `players`, `sessions`, `nonces`, `locks`, `scores`), `migrations/0003_chain.sql` (on-chain state of each class, `drips`) and `migrations/0004_seal_sweep.sql` (`locks.seal_checked`).

## Credits

Roughly 1,300 to 1,600 a day at the graduation rate seen on 9 Dec (several a minute in bursts): graduations on the stream (0.1 credit each), a batched pools call about every 3 minutes, Token Info only for viable graduates, one megafilter call every 5 minutes, about 30 a day for classes and about 2 per practice card. A daily cap (`DAILY_CREDIT_CAP`, default 3,000) pauses the recorder and practice if something misbehaves; classes keep a 10% reserve above it. App traffic never calls CoinGecko.

## Setup

```bash
npm install
npx wrangler login
npx wrangler d1 create graduates          # put the printed database_id in wrangler.jsonc
npm run db:migrate:remote
npx wrangler secret put COINGECKO_API_KEY  # paste the key; it never goes in git
npx wrangler secret put ADMIN_TOKEN        # 32 or more random characters, for /admin routes
npx wrangler secret put ORACLE_KEYPAIR     # the oracle's keypair file (JSON array of 64 bytes)
npx wrangler secret put SOLANA_RPC_URL     # a keyed devnet RPC URL; the public endpoint refuses Workers
npm run deploy
```

A secret change does not restart the running Recorder, which keeps the old values until it restarts. After changing one without a deploy, restart it with `POST /admin/recorder/restart`; `GET /admin/rpc` then shows which RPC host the Worker uses (never the key) and whether it answers as devnet. The Worker sends nothing through an RPC whose genesis hash is not devnet's.

The program's admin tasks run from this folder with the admin keypair (`~/.secrets/graduates/ledger-admin.json` by default):

```bash
npm run ledger -- status
npm run ledger -- init-config
npm run ledger -- fund-oracle 1.5
npm run ledger -- fund <address> 0.02        # devnet test SOL for a tester
npm run ledger -- oracle-open <class>         # manual open_class if the Worker's RPC is down
npm run ledger -- seal-status <class> <wallet>
npm run ledger:smoke                          # opens, seals and settles throwaway classes on devnet
```

The Worker needs an RPC endpoint that accepts server traffic: the public devnet endpoint answers 403 to Cloudflare Workers. Set a keyed devnet URL with `npx wrangler secret put SOLANA_RPC_URL`.

Local checks need no key:

```bash
npm run typecheck
npm test
npm run db:migrate:local && npm run dev    # then open /v1/health
```

## Endpoints

| Route | Auth | Returns |
|---|---|---|
| `GET /v1/health` | None | Recorder status and 24-hour counts |
| `GET /v1/sources` | None | Endpoint map, attribution and rule summary for the Data sources screen |
| `POST /v1/auth/nonce` | None for `signin`; session for `lock` and `claim` | `{ nonce, issuedAt, expiresAt }`, valid 5 minutes, single use |
| `POST /v1/auth/siws` | None | `{ address, signedMessage (base64), signature }` from `solana:signIn` or `signMessages`. Checks domain `graduates`, address, nonce, times and the Ed25519 signature, then returns a 30-day session `{ token, wallet, expiresAt }` |
| `GET /v1/class/current` | Optional | `{ class, next }`: the class taking calls with its five frozen cards, timers, multiplier and my lock |
| `GET /v1/class/:id` | Optional | Any opened class; results, the House's score and my score once settled |
| `POST /v1/class/:id/lock` | Session | `{ message, signature }`: the lock message signed with `signMessages`. One lock per wallet per class |
| `GET /v1/practice` | None | Five settled practice cards from the last 72 hours, with outcomes |
| `POST /v1/class/:id/seal` | Session | `{ signature? }` after the wallet sends `seal`: reads the Seal account on devnet and checks it holds this lock's hash. 202 while the transaction is still landing |
| `POST /v1/drip` | Session | 0.01 devnet SOL for a seal, once per wallet per UTC day (skipped when the wallet already has enough) |
| `GET /v1/me` | Session | Streak, totals, record against the House and history |

Sessions travel as `Authorization: Bearer <token>`. Response types are in `packages/shared/src/api.ts`.

Admin routes need `Authorization: Bearer <ADMIN_TOKEN>`: `GET /admin/probe?path=/onchain/...` (CoinGecko through the Worker's key), `GET /admin/slate/preview?class=N&at=T0` (dry run), `POST /admin/class/:id/rebuild`, `POST /admin/class/:id/resettle`, `POST /admin/token/:mint/hide`, `GET /admin/evaluate?mint=...` (one graduate's outcome so far), `POST /admin/jobs/run?job=classes|practice|chain|seals`, `GET /admin/rpc` (the Solana RPC's host and health) and `POST /admin/recorder/restart` (picks up changed secrets).

## Attribution

Data from CoinGecko. Every screen that shows it carries "Powered by Coingecko API", linked to https://www.coingecko.com/en/api/.
