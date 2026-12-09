![Graduates](brand/wordmark-dark.png)

# Graduates

A game for Solana phones. Every 12 hours, Graduates serves a class of five tokens that just graduated from a Solana launchpad. You call each one Survive or Rug, lock your calls with a wallet signature, and get the result 24 hours later, settled by CoinGecko data. A Seeker league, verified with the Seeker Genesis Token, plays for weekly SKR prizes.

Built for the Long Tail hackathon (CoinGecko API x Superteam), Seeker Mobile Apps track. The app starts from the official solana-mobile `expo-kit-wallet` template; everything else in this repository was written from 9 Dec 2026.

Status: in development. The graduation recorder is live; the game loop is being built.

## Repository

| Path | What it is |
|---|---|
| `apps/mobile` | The Android app: Expo SDK 58 and React Native, with Mobile Wallet Adapter through `@wallet-ui/react-native-kit` |
| `services/api` | A Cloudflare Worker with D1 and a Durable Object. It records every Solana launchpad graduation from CoinGecko's OnchainNewToken stream and snapshots each one an hour later. Rounds, sign-in and the game API come next. See [services/api/README.md](services/api/README.md). |

## Data

Powered by [Coingecko API](https://www.coingecko.com/en/api/). Onchain data from [GeckoTerminal](https://www.geckoterminal.com). The CoinGecko key lives only in the Worker's secrets; the app never calls CoinGecko directly and ships no key.

## Running it

```bash
# API (needs no key for local checks)
cd services/api && npm install && npm run typecheck && npm test

# App (needs a development build on an Android phone or emulator)
cd apps/mobile && npm install && npx expo start --dev-client
```

Push notifications use Firebase. Expo cloud builds read `google-services.json` from the `GOOGLE_SERVICES_JSON` file variable; local builds need a copy in `apps/mobile/`, which git ignores.
