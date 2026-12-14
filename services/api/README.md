# Graduates API

A Cloudflare Worker for Graduates. It records every token that graduates from a Solana launchpad bonding curve, runs the classes (build the slate, open, settle, score), settles practice cards, ranks the boards, sends push notifications, checks Seeker Genesis Tokens and .skr names on mainnet, and serves the app. The rules live in [`packages/shared`](../../packages/shared), shared with the app.

## How it records

| Part | What it does |
|---|---|
| Recorder (Durable Object) | Holds CoinGecko's OnchainNewToken WebSocket, filtered to Solana `launchpad_graduated` events, and runs a 30-second alarm loop. It reconnects with backoff, and treats 90 seconds without a frame as a dead socket. |
| First-hour snapshot | About every 3 minutes, for graduates between 1 and 3 hours old: the destination pool's price, liquidity and first-hour flow for all of them (one batched call), and Token Info (GT Score and sub-scores, holders, top-10 share, developer holding, mint and freeze authority) for those with at least $3,000 of liquidity and 10 unique traders in the hour. The rest are stored as `grad1h_thin`. These values change and cannot be fetched for the past. |
| Safety net | Every 5 minutes, the pool megafilter lists the newest pools on PumpSwap, Meteora DAMM v2, Raydium and Meteora, and `tokens/multi` confirms graduation from `launchpad_details`. On a plan without the megafilter it falls back to `new_pools`. |
| Cron | `*/5 * * * *` wakes the Recorder and the Pusher if either was evicted, and restarts either one that still runs a version uploaded before the Worker's (after a deploy a running object can keep the previous version). `/v1/health` shows every version. |

## How it runs classes

Each 30-second tick runs at most one class job, before the recorder's own jobs:

| Job | When | What it does |
|---|---|---|
| Build the slate | 15 minutes before T0 (00:45 and 12:45 UTC) | Candidates graduated 12 hours to 1 hour before T0 with a first-hour snapshot, not hidden or NSFW, unused for 7 days. Their pools are read live (`pools/multi`) and filtered by tier: $5,000 liquidity and 25 unique traders in the last hour, relaxing to $3,000 and 10, then to a 24-hour window. Fresh Token Info gives GT Scores, and `pickSlate` takes two at 75 or more, two below and the one closest to 75, shuffled by class number. The slate hash is stored. If no tier has five, the class is skipped. |
| Open | T0 (01:00 and 13:00 UTC) | Reads the five pools, Token Info and top holders, freezes the evidence on each card, sets the House call from the GT Score at T0, and records the T0 price and liquidity. Retries every minute for 30 minutes if CoinGecko fails. |
| Settle | T0 + 24 h + 3 min | 5-minute candles from T0 to T0 + 24 h (`ohlcv/minute`, priced in the token) and liquidity removals (`liquidity_events`, PumpSwap and Meteora DAMM v2) decide each card with `decideOutcome`. Missing prices retry every 5 minutes for 2 hours, then the card is void. Every lock is scored. |
| Practice | Every 5 minutes, on a tick with nothing else to do, and on the next tick while a batch comes back full | Each viable graduate settles 24 hours after its first-hour snapshot, with that snapshot as T0, in batches of six. A scan reads only the newest 3 hours of snapshots that could be due, where every unsettled card sits while the recorder runs; once an hour, and when the Recorder starts, it reads the whole 72-hour window for cards an outage left behind. Scanning that window on every tick read about 7 million D1 rows a day, over the free plan's 5 million. |
| Ledger | Every tick without a class job | With `ORACLE_KEYPAIR` set, reads each class account on devnet and sends what is missing: `open_class` once the class opens, `settle_class` once it settles. A dropped transaction is sent again; a mismatch is recorded in `chain_error`. |
| Seal sweep | Ticks with no ledger work | Two minutes after a class locks, no more seals can land, so every lock the app never confirmed (it closed, or the RPC failed) has its Seal account read once, 20 at a time. A seal matching the lock is recorded with the transaction that created it. |

## How it sends pushes

A second Durable Object, the Pusher, runs the push queue on its own 30-second alarm, so sending never competes with the Recorder for an invocation's 50 external requests. Pushes go through Expo's push service to FCM.

| Push | Queued | Sent to | Opens |
|---|---|---|---|
| Class open, with results | When the class opens, after the class that opened 24 hours earlier settles (it waits up to 10 minutes for that) | Every player with the `classes` channel on; players who locked the earlier class get their result in the same push | `/class/current` |
| Lock reminder (off by default) | 6 hours after the class opens | Players with `reminders` on who have not locked it, at most one a day | `/class/{id}` |
| Test | On request (`POST /v1/push/test`) | The player who asked | Their latest settled class |

Each player gets each push once. A push due in the player's quiet hours (default 23:00 to 08:00 in their own time zone) waits until they end and is never dropped for it, but a push is not sent after it expires (the class push when the class locks). Lines that depend on the time, such as "x1.5 for the first 30 minutes" or the hours left, are filled in when the push is sent. No player gets more than three pushes in 24 hours, test pushes aside. Messages go to Expo 100 at a time; receipts are read 15 minutes later, and a token Expo reports as `DeviceNotRegistered` is dropped. A device token belongs to one wallet at a time.

Enhanced push security is on for the Expo account, so Expo refuses any push without an access token. The Worker sends every request to Expo with the `EXPO_ACCESS_TOKEN` secret, a token of a robot user with the Viewer role: that role is enough to send pushes, and it cannot build, publish updates or read credentials.

Data lives in D1: `migrations/0001_recorder.sql` (`graduates`, `snapshots`, `usage`, `recorder_log`), `migrations/0002_rounds.sql` (`classes`, `class_cards`, `practice_cards`, `players`, `sessions`, `nonces`, `locks`, `scores`), `migrations/0003_chain.sql` (on-chain state of each class, `drips`) , `migrations/0004_seal_sweep.sql` (`locks.seal_checked`) , `migrations/0005_push.sql` (`push_queue`, each player's time zone, and when each class's pushes were queued) and `migrations/0006_seeker.sql` (each player's Genesis Token number, the last check's result, and when the .skr name was last looked up).

## Seeker league

Seeker checks run only on the server, against mainnet through `MAINNET_RPC_URL` (refused unless its genesis hash is mainnet's), with Solana Mobile's [`@solana-mobile/skr-genesis-token`](https://www.npmjs.com/package/@solana-mobile/skr-genesis-token) and [`@solana-mobile/skr-domain`](https://www.npmjs.com/package/@solana-mobile/skr-domain).

- **Genesis Token.** After sign-in, and whenever the player asks from Me, the app calls `POST /v1/seeker/verify`. The Worker reads the session wallet's Seeker Genesis Tokens and claims one for it: the one it already claimed if it still holds it, else the lowest-numbered one. A token counts for one wallet at a time (`players.sgt_mint` is unique). A Genesis Token is a one-of-one NFT, so when it turns up in another wallet that verifies, the claim moves there and the old wallet shows `moved`. A wallet that holds none loses its claim. An RPC failure answers 503, never "no Seeker".
- **What counts.** In the Seeker league a class counts only if the player locked it while their claim stood (`locks.locked_at >= players.sgt_verified_at`), so moving a token between wallets cannot carry results that were already known.
- **.skr names.** Only the wallet's primary name counts, because anyone can send a name to a wallet. It is looked up at most once an hour (on `GET /v1/me` and on verify), found or not, and boards show it beside the address.

## Player data

`DELETE /v1/me` (Me, Delete my data in the app) removes every row about the wallet. Retention follows the privacy policy: the Pusher prunes once an hour, deleting push records after 30 days, clearing drip IP addresses after 7 days, and removing expired nonces and sessions. The privacy policy and terms live in `packages/shared/src/legal.ts`, so the app screens and the `/privacy` and `/terms` pages always say the same thing.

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
npx wrangler secret put EXPO_ACCESS_TOKEN  # optional, needed once enhanced push security is on
npx wrangler secret put MAINNET_RPC_URL    # a keyed mainnet RPC URL, for Seeker Genesis Tokens and .skr names
npm run deploy
```

A secret change does not restart the running Recorder or Pusher, which keep the old values until they restart. After changing one without a deploy, restart them with `POST /admin/recorder/restart` and `POST /admin/pusher/restart`; `GET /admin/rpc` then shows which RPC host the Worker uses (never the key) and whether it answers as devnet. The Worker sends nothing through an RPC whose genesis hash is not devnet's.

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
| `GET /v1/health` | None | Worker, Recorder and Pusher versions and status, and 24-hour counts |
| `GET /v1/sources` | None | Endpoint map, attribution and rule summary for the Data sources screen |
| `POST /v1/auth/nonce` | None for `signin`; session for `lock` and `claim` | `{ nonce, issuedAt, expiresAt }`, valid 5 minutes, single use |
| `POST /v1/auth/siws` | None | `{ address, signedMessage (base64), signature }` from `solana:signIn` or `signMessages`. Checks domain `graduates`, address, nonce, times and the Ed25519 signature, then returns a 30-day session `{ token, wallet, expiresAt }` |
| `GET /v1/class/current` | Optional | `{ class, next }`: the class taking calls with its five frozen cards, timers, multiplier and my lock |
| `GET /v1/class/:id` | Optional | Any opened class; results, the House's score and my score once settled |
| `POST /v1/class/:id/lock` | Session | `{ message, signature }`: the lock message signed with `signMessages`. One lock per wallet per class |
| `GET /v1/practice` | None | Five settled practice cards from the last 72 hours, with outcomes |
| `POST /v1/class/:id/seal` | Session | `{ signature? }` after the wallet sends `seal`: reads the Seal account on devnet and checks it holds this lock's hash. 202 while the transaction is still landing |
| `POST /v1/drip` | Session | 0.01 devnet SOL for a seal, once per wallet per UTC day (skipped when the wallet already has enough) |
| `GET /v1/me` | Session | Streak, totals, record against the House, history, `.skr` name and Seeker league standing (`seekerLeague`) |
| `DELETE /v1/me` | Session | Deletes everything the server holds about the wallet, in one transaction: player row, sessions, locks, scores, push records, drips and nonces. Seals on Solana stay there |
| `GET /privacy`, `GET /terms` | None | The privacy policy and terms of use as web pages, from the same text the app shows (`packages/shared/src/legal.ts`) |
| `GET /v1/seeker` | Session | The player's Seeker league standing: `verified`, `none`, `moved` or `unchecked`, with the token's mint and number |
| `POST /v1/seeker/verify` | Session | Checks the wallet's Genesis Tokens on mainnet and claims one; answers from the last check if it was under 15 seconds ago |
| `GET /v1/leaderboard` | Optional | `?league=global\|seeker&period=week\|class\|all`, with `&week=<Monday 00:00 UTC>` or `&class=<id>` to page. Ranked rows (ties share a rank on equal points and correct calls), the signed-in player's own row, and the week or class to page to. A class counts in the week it opens; pre-season classes 1 to 3 have class boards but count toward no week or the season; test classes never count |
| `GET /v1/push` | Session | The player's push settings: on or off, channels, quiet hours and time zone |
| `POST /v1/push/register` | Session | `{ token, channels?, quietFrom?, quietTo?, timeZone?, tzOffsetMin? }`: registers this device's Expo push token |
| `POST /v1/push/settings` | Session | The same settings without a token |
| `DELETE /v1/push` | Session | Turns push off and drops anything still queued |
| `POST /v1/push/test` | Session | Sends one push now; at most one every 30 seconds |

Sessions travel as `Authorization: Bearer <token>`. Response types are in `packages/shared/src/api.ts`.

Each IP address gets a budget per minute (`src/limits.ts`, with the Workers Rate Limiting bindings in `wrangler.jsonc`): 120 ordinary reads, 30 heavy reads (`/v1/practice`, `/v1/leaderboard`, `/v1/health`) and 30 writes. Over budget, the API answers 429 with `code: "rate_limited"` and `Retry-After: 60`. The free plan's D1 limits (5 million rows read and 100,000 written a day) are shared by the whole game, so the budgets keep one client from spending them. The counters are kept per Cloudflare location and sync between its machines after a delay: a client on one kept-alive connection, like the app, is cut off at the budget, while one opening new connections can get further before the counts meet. Tested 14 Dec: 30 heavy reads on one connection, then 429. The public reads the website makes from the browser (`GET /v1/class/current`, `/v1/leaderboard`, `/v1/sources` and `/v1/health`) carry `Access-Control-Allow-Origin: *`; nothing else does, and the API answers no preflight, so a browser can never send a session token cross-origin.

Admin routes need `Authorization: Bearer <ADMIN_TOKEN>`: `GET /admin/probe?path=/onchain/...` (CoinGecko through the Worker's key), `GET /admin/slate/preview?class=N&at=T0` (dry run), `POST /admin/class/:id/rebuild`, `POST /admin/class/:id/resettle`, `POST /admin/token/:mint/hide`, `GET /admin/evaluate?mint=...` (one graduate's outcome so far), `POST /admin/jobs/run?job=classes|practice|chain|seals|push` (`push` takes `&at=<unix>` to run the queue as of another time), `GET /admin/rpc` (the Solana RPC's host and health) , `POST /admin/recorder/restart` and `POST /admin/pusher/restart` (pick up changed secrets), `GET /admin/seeker/inspect?wallet=...` (what mainnet says about any wallet, read only) and `POST /admin/seeker/release?mint=...` (frees a Genesis Token's claim).

## Attribution

Data from CoinGecko. Every screen that shows it carries "Powered by Coingecko API", linked to https://www.coingecko.com/en/api/.
