# Store listing

Text and images for the Solana dApp Store listing, entered at [publish.solanamobile.com](https://publish.solanamobile.com). Paste each field as written.

| Field | Value |
|---|---|
| App name | Graduates |
| Package | `app.graduates.mobile` |
| Category | Games |
| Website | https://graduates.vigneshchaturvedi.workers.dev |
| Privacy policy | https://graduates-api.vigneshchaturvedi.workers.dev/privacy |
| Terms of use | https://graduates-api.vigneshchaturvedi.workers.dev/terms |
| Support | https://github.com/vignesh-chaturvedi/graduates/issues |

## Short description

Call new Solana tokens Survive or Rug. See who was right 24 hours later.

## Long description

Will it survive its first day?

Every 12 hours, Graduates serves a class of five tokens that have just graduated from a Solana launchpad into a real pool. Each card shows the evidence CoinGecko has at that moment: liquidity, traders, holders and how concentrated they are, the developer's holding, mint and freeze authority, and CoinGecko's GT Score. Call each token Survive or Rug, then lock your five calls with a free wallet signature.

The class settles 24 hours later on CoinGecko data. A token rugs if its price falls to a fifth of where it opened, or if half of its liquidity is pulled. The reveal replays each token's day as a price line, and a push tells you when it lands.

- Play against the House, a rule-based caller that goes by the GT Score.
- Keep a streak, climb the weekly boards, and share your result as an image.
- Seeker owners rank in a league of their own, verified by the Seeker Genesis Token, with their .skr names on the boards.
- Seal your calls on Solana: the fingerprint of your lock goes to the Graduates program on devnet, where anyone can check it.
- Practice any time on tokens that have already settled.
- A home-screen widget shows the open class and your streak.

Graduates is free. Locking costs nothing and sends no transaction, there are no purchases, and there is nothing to wager. It is practice in reading new tokens, not financial advice.

Powered by CoinGecko API. Onchain data from GeckoTerminal.

## What's new in 1.0.0

First release: a class every 12 hours, practice rounds, boards and the Seeker league, push notifications, the home-screen widget and the share card.

## Images

| Asset | File |
|---|---|
| Icon, 512 x 512 | `brand/store-icon-512.png` |
| Banner, 1200 x 600 | `brand/store-banner-1200x600.png` (made by `brand/tools/make-banner.js`) |
| Screenshots | `docs/screenshots/`, taken on the release build |

## Before the first submission

- The release APK is signed by the keystore Expo holds for this project. Every later update must be signed by the same key, so keep a backup of it (`eas credentials`, Android, production, download the keystore) somewhere outside the repository.
- The portal registers the publisher with a Solana keypair you create and keep, and mints the App NFT. It asks for about 0.2 SOL on mainnet. Both the keypair and the App NFT are permanent.
- Review is done by people and takes a few business days.
