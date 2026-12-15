![Graduates](brand/wordmark-dark.png)

# Graduates

**Download:** [graduates-1.0.0.apk](https://github.com/vignesh-chaturvedi/graduates/releases/download/v1.0.0/graduates-1.0.0.apk) from the [v1.0.0 release](https://github.com/vignesh-chaturvedi/graduates/releases/tag/v1.0.0), for Android 7.0 or later.

A game for Solana phones. Every 12 hours, Graduates serves a class of five tokens that just graduated from a Solana launchpad. You call each one Survive or Rug, lock your calls with a wallet signature, and get the result 24 hours later, settled by CoinGecko data. Seeker owners, verified by their Seeker Genesis Token, also rank in a league of their own.

Built for the Long Tail hackathon (CoinGecko API x Superteam), Seeker Mobile Apps track. The app starts from the official solana-mobile `expo-kit-wallet` template; everything else in this repository was written from 9 Dec 2026.

Status: live since Thu 10 Dec 2026. As of Tue 15 Dec 04:40 UTC the recorder has caught 13,728 graduations from CoinGecko's stream, nine classes have opened on schedule (class 5 was skipped during a database outage on 12 Dec), seven have settled with their outcomes written to devnet, and 738 practice cards have settled.

## Demo

- [Watch the 2:28 demo](https://youtu.be/oX2brUK0aMQ): a new class, reading a card, the wallet flow, the House and the 24-hour result.
- [Unedited screen recording of the wallet flow](https://youtu.be/TC8olimKpbk) (34 seconds): five calls, Sign In With Solana and a signed lock with Solana Mobile's Fake Wallet, recorded on an Android phone running v1.0.0.

## Screenshots

From the release build on 15 Dec 2026, with real classes:

<p>
  <img src="docs/screenshots/class-deck.png" width="250" alt="A card in class 10: a fresh graduate with its CoinGecko evidence and the House's call">
  <img src="docs/screenshots/locked.png" width="250" alt="Five calls locked with a wallet signature; results 24 hours after the class opened">
  <img src="docs/screenshots/results.png" width="250" alt="Class 8's results: each token's 24-hour price path, its outcome and whether the House was right">
</p>
<img src="docs/screenshots/widget.png" width="360" alt="The home-screen widget after a lock: class 10, three Survive and two Rug, results Wed 06:30">

A card in class 10, five calls locked, class 8's results, and the home-screen widget after the lock.

## Try it

1. Download [graduates-1.0.0.apk](https://github.com/vignesh-chaturvedi/graduates/releases/download/v1.0.0/graduates-1.0.0.apk) from the [v1.0.0 release](https://github.com/vignesh-chaturvedi/graduates/releases/tag/v1.0.0) onto an Android phone with a Solana wallet app, such as Phantom, Solflare, or Seed Vault on a Seeker, and install it.
2. Class shows the open class: five tokens, each with the CoinGecko evidence taken when the class opened. Swipe right for Survive and left for Rug, or use the buttons.
3. Sign in and lock: one Sign In With Solana prompt, then one message signature. Neither is a transaction, and neither costs anything.
4. Optional: Seal on Solana writes the lock's hash to the ledger program on devnet. The app tops the wallet up with devnet SOL first.
5. The class settles 24 hours after it opens. A push brings the results, and the reveal shows each token's 24-hour price path, its outcome and your score against the House.
6. While you wait: practice rounds on tokens that have already settled, the boards, the home-screen widget and the share card.

Wallets, as tested on a phone on 15 Dec 2026:

- **Sign in and lock** work with Phantom, Solflare and Fake Wallet as installed. Both are free message signatures, and the app asks wallets for mainnet, so no wallet setting is needed. Wallets see the app as `graduates.vigneshchaturvedi.workers.dev`, verified through Digital Asset Links.
- **The seal** (optional) is a devnet transaction, so the wallet has to be on devnet. Solflare with its network set to Devnet seals. Phantom 26.46 asks for Testnet Mode and then drops the devnet transaction, so seal from another wallet. Fake Wallet makes a new account for every connection, so it cannot seal a lock it signed in an earlier connection.

## How CoinGecko API is used

Every card, House call and outcome comes from CoinGecko onchain data, read by the Worker on a schedule. The app only talks to the Graduates API and the wallet, and ships no key. The app's Data sources screen shows the same map.

| CoinGecko data | Used for | Shown in |
|---|---|---|
| OnchainNewToken stream, `launchpad_graduated` events | Catching each graduation about 2 seconds after it happens | Launchpad and graduation time on every card |
| `/onchain/pools/megafilter` and `/onchain/networks/solana/new_pools` | A safety net for graduations the stream missed | Not shown directly |
| `/onchain/networks/solana/tokens/multi/{tokens}` | Launchpad completion and the pool the token moved into | Graduation time |
| `/onchain/networks/solana/pools/multi/{pools}` | Price, liquidity, buys, sells, buyers, sellers and unique traders | Card evidence, slate filters and settlement |
| `/onchain/networks/solana/tokens/{token}/info` | GT Score and its parts, holders, top-10 share, developer holding, mint and freeze authority | Card evidence and the House call |
| `/onchain/networks/solana/tokens/{token}/top_holders` | Top-10 holders' unrealized gains | Card evidence |
| `/onchain/networks/solana/pools/{pool}/ohlcv/minute` | 5-minute prices from the class opening to 24 hours later | The outcome and the reveal chart |
| `/onchain/networks/solana/pools/{pool}/liquidity_events` | Liquidity removals on PumpSwap and Meteora DAMM v2 pools | The outcome and the reveal markers |

A token rugs when its price falls to 20% of its opening price or less, or when liquidity removals reach half of its opening liquidity; otherwise it survives. On a full day the recorder spends about 1,750 of the 3,000 daily credits.

## How Solana Mobile is used

- **Mobile Wallet Adapter**, through `@wallet-ui/react-native-kit` from the official `expo-kit-wallet` template. Every wallet step happens in the phone's own wallet app:
  - **Sign in**: Sign In With Solana (`solana:signIn`) over a one-time nonce from the API, which checks the domain, address, nonce, times and the Ed25519 signature before opening a 30-day session. For a wallet without sign-in support, the adapter signs the same message with `signMessages`.
  - **Lock**: the five calls are signed with `signMessages`. It is free and sends no transaction; the API verifies the signature and stores the calls before any outcome exists.
  - **Seal** (optional): `signAndSendTransactions` sends the `seal` instruction to the Graduates ledger program on devnet, storing the SHA-256 of the signed lock. The app tops the wallet up with devnet SOL first.
- **The ledger program** (Pinocchio, devnet): the oracle writes each class's slate hash when it opens and its outcomes when it settles, so a class and a player's seal can be checked on chain. See [On chain](#on-chain).
- **Seeker Genesis Token**: after sign-in, the server checks the wallet's Genesis Tokens on mainnet with `@solana-mobile/skr-genesis-token` and places Seeker owners in the Seeker league, one entry per token.
- **.skr names**: the server looks up a player's primary .skr name with `@solana-mobile/skr-domain` and shows it on the boards.
- **The phone**: a push for each class and its results that opens the right screen, even from a closed app; a home-screen widget with the open class and your streak; haptics on every call; and the Android share sheet for the result card.
- **dApp Store**: the listing text and images are in [docs/listing.md](docs/listing.md).

## The House

The House calls Survive when a token's GT Score is 75 or more as the class opens, and Rug otherwise. It has been easy to beat so far: over classes 1 to 8 it called Rug on 33 of 35 cards and was right on 14. On 738 settled practice cards the GT Score barely separated survivors from rugs; the House was right 54% of the time, about what calling Rug on every card gets. Reading the rest of the evidence (liquidity, traders, holder concentration, the price since the first hour) is how players beat it.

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

## What's next

- Weekly SKR prizes for the Seeker league, paid from a treasury on mainnet. Not built yet.
- The ledger program on mainnet, once devnet has run cleanly through judging.
- A listing on the Solana dApp Store.

## Running it

Every setting the project reads is listed, with placeholder values, in [.env.example](.env.example).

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

## License

MIT, see [LICENSE](LICENSE). The app in `apps/mobile` started from Solana Mobile's `expo-kit-wallet` template, whose files keep their Apache License 2.0 ([apps/mobile/LICENSE](apps/mobile/LICENSE)). The site's Fraunces typeface is under the SIL Open Font License ([site/public/fonts/OFL.txt](site/public/fonts/OFL.txt)).
