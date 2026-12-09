# Graduates API

A Cloudflare Worker for Graduates. Right now it does one job: it records every token that graduates from a Solana launchpad bonding curve, and one hour after graduation it records the evidence the game shows on its cards. Game outcomes need 24 hours of history, so this recorder runs from day one.

## How it records

| Part | What it does |
|---|---|
| Recorder (Durable Object) | Holds CoinGecko's OnchainNewToken WebSocket, filtered to Solana `launchpad_graduated` events, and runs a 30-second alarm loop. It reconnects with backoff, and treats 90 seconds without a frame as a dead socket. |
| First-hour snapshot | About every 3 minutes, for graduates between 1 and 3 hours old: the destination pool's price, liquidity and first-hour flow for all of them (one batched call), and Token Info (GT Score and sub-scores, holders, top-10 share, developer holding, mint and freeze authority) for those with at least $3,000 of liquidity and 10 unique traders in the hour. The rest are stored as `grad1h_thin`. These values change and cannot be fetched for the past. |
| Safety net | Every 5 minutes, the pool megafilter lists the newest pools on PumpSwap, Meteora DAMM v2, Raydium and Meteora, and `tokens/multi` confirms graduation from `launchpad_details`. On a plan without the megafilter it falls back to `new_pools`. |
| Cron | `*/5 * * * *` only wakes the Recorder if it was ever evicted. |

Data lives in D1 (`migrations/0001_recorder.sql`): `graduates`, `snapshots`, `usage` (credits per endpoint per UTC day) and `recorder_log`.

## Credits

Roughly 1,300 to 1,600 a day at the graduation rate seen on 9 Dec (several a minute in bursts): graduations on the stream (0.1 credit each), a batched pools call about every 3 minutes, Token Info only for viable graduates, and one megafilter call every 5 minutes. A daily cap (`DAILY_CREDIT_CAP`, default 3,000) pauses REST calls if something misbehaves. App traffic never calls CoinGecko.

## Setup

```bash
npm install
npx wrangler login
npx wrangler d1 create graduates          # put the printed database_id in wrangler.jsonc
npm run db:migrate:remote
npx wrangler secret put COINGECKO_API_KEY  # paste the key; it never goes in git
npm run deploy
```

Local checks need no key:

```bash
npm run typecheck
npm test
npm run db:migrate:local && npm run dev    # then open /v1/health
```

## Endpoints

| Route | Returns |
|---|---|
| `GET /v1/health` | Recorder status (socket, last frame, last graduation, last job results, last error) and 24-hour counts: graduates, how each was detected, snapshots, credits used today |

## Attribution

Data from CoinGecko. Every screen that shows it carries "Powered by Coingecko API", linked to https://www.coingecko.com/en/api/.
