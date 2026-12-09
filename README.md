![Graduates](brand/wordmark-dark.png)

# Graduates

A game for Solana phones. Every 12 hours, Graduates serves a class of five tokens that just graduated from a Solana launchpad. You call each one Survive or Rug, lock your calls with a wallet signature, and get the result 24 hours later, settled by CoinGecko data. A Seeker league, verified with the Seeker Genesis Token, plays for weekly SKR prizes.

Built for the Long Tail hackathon (CoinGecko API x Superteam), Seeker Mobile Apps track. The app starts from the official solana-mobile `expo-kit-wallet` template; everything else in this repository was written from 9 Dec 2026.

Status: in development. The graduation recorder, the class engine, boards, push notifications, the Seeker league check and the ledger program on devnet are live, and the app's class deck, lock, seal, practice, results, boards, Seeker league, notification settings, home-screen widget and share card run on a development build. Class 1 opens Thu 10 Dec 2026 at 13:00 UTC.

## Repository

| Path | What it is |
|---|---|
| `apps/mobile` | The Android app: Expo SDK 58 and React Native, with Mobile Wallet Adapter through `@wallet-ui/react-native-kit` |
| `services/api` | A Cloudflare Worker with D1 and a Durable Object. It records every Solana launchpad graduation from CoinGecko's OnchainNewToken stream, builds, opens and settles the classes, settles practice cards, ranks the boards, sends push notifications through Expo, checks Seeker Genesis Tokens and .skr names on mainnet, and serves sign-in, locks and seals to the app. See [services/api/README.md](services/api/README.md). |
| `packages/shared` | The game's rules, signed message formats, ledger layouts and API types, used by the Worker and the app. See [packages/shared/README.md](packages/shared/README.md). |
| `programs/ledger` | `graduates_ledger`, a Pinocchio program on devnet: each class's slate hash and outcomes, and one seal per player per class. See [programs/ledger/README.md](programs/ledger/README.md). |
| `site` | The landing page, [graduates.vigneshchaturvedi.workers.dev](https://graduates.vigneshchaturvedi.workers.dev): static files on Cloudflare, with a live line for the open class. See [site/README.md](site/README.md). |
| `brand` | Logo, app icon, wordmarks and the brand guide ([brand.md](brand.md)) |

## On chain

| | Address |
|---|---|
| Program (devnet) | [`HiSGzWS9xzccUCWNtL1AXoLNepDuqd5Xb6CToEqbjXgs`](https://explorer.solana.com/address/HiSGzWS9xzccUCWNtL1AXoLNepDuqd5Xb6CToEqbjXgs?cluster=devnet) |
| Config | [`HepNktTnv1Y5zZdsmp5kLmMi58G67y3r9FXBQDQjUZY6`](https://explorer.solana.com/address/HepNktTnv1Y5zZdsmp5kLmMi58G67y3r9FXBQDQjUZY6?cluster=devnet) |
| Oracle | [`687S1WrRfohrHzFeum3W8WXXiqiWShzQBqWZY7bnd9We`](https://explorer.solana.com/address/687S1WrRfohrHzFeum3W8WXXiqiWShzQBqWZY7bnd9We?cluster=devnet) |

When a class opens, the oracle writes its slate hash; 24 hours later it writes the outcomes. A player's seal stores the SHA-256 of their signed lock message, so anyone can check a lock against the chain.

## Privacy and terms

[Privacy Policy](https://graduates-api.vigneshchaturvedi.workers.dev/privacy) and [Terms of Use](https://graduates-api.vigneshchaturvedi.workers.dev/terms). The app shows the same text, and Me, Delete my data removes everything the server holds about a wallet.

## Data

Powered by [Coingecko API](https://www.coingecko.com/en/api/). Onchain data from [GeckoTerminal](https://www.geckoterminal.com). The CoinGecko key lives only in the Worker's secrets; the app never calls CoinGecko directly and ships no key.

## Running it

```bash
# Rules
cd packages/shared && npm install && npm run typecheck && npm test

# API (needs no key for local checks)
cd services/api && npm install && npm run typecheck && npm test

# Ledger program (Anza CLI; Mollusk needs Rust 1.99.1)
cd programs/ledger && cargo build-sbf && SBF_OUT_DIR=$PWD/target/deploy cargo +1.99.1 test

# App (needs a development build on an Android phone or emulator)
cd apps/mobile && npm install && npx expo start --dev-client
```

Push notifications use Firebase. Expo cloud builds read `google-services.json` from the `GOOGLE_SERVICES_JSON` file variable; local builds need a copy in `apps/mobile/`, which git ignores.
