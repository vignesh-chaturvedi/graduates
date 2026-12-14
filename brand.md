# Graduates brand

## The idea

Graduation day for tokens. A token that fills its launchpad bonding curve "graduates" to a real pool, and most don't last the day. Graduates asks one question about each: will it survive its first 24 hours out? The brand borrows from graduation (the mortarboard, the class, results day) and from trading (the candlestick).

## Logo

The mark is a mortarboard whose gold tassel ends in a candlestick.

| File | Use |
|---|---|
| `brand/logo-mark.svg` | The mark on its own, transparent |
| `brand/app-icon.svg`, `brand/icon-1024.png` | App icon, mark on Ink |
| `brand/store-icon-512.png` | dApp Store icon (512 x 512, opaque) |
| `brand/store-banner-1200x600.png` | dApp Store banner (1200 x 600), made by `brand/tools/make-banner.js` |
| `brand/wordmark-dark.svg` / `.png` | Mark and name on Ink, for READMEs, decks and social |
| `brand/wordmark-light.svg` / `.png` | Mark and name on Paper |
| `apps/mobile/assets/images/*` | Launcher icon, adaptive icon layers, monochrome icon, splash |

- Clear space around the mark: the height of the candle body.
- Minimum size: 24 px for the mark, 120 px wide for the wordmark.
- At rest the candle is gold. In motion it may turn Survive green or Rug red, as the reveal lands.
- Don't recolor the board, add gradients, outlines or shadows, stretch it, or set it on busy images.

To regenerate after changing the mark: `npm i @resvg/resvg-js` in a scratch folder, then `node brand/tools/make-brand.js .` and `node brand/tools/make-wordmark.js .` from the repository root (with `NODE_PATH` pointing at that folder's `node_modules`).

## Colour

Dark is the default theme; light uses the same colours on Paper. Contrast ratios are WCAG 2 values against the ground named.

| Name | Hex | Use | Contrast |
|---|---|---|---|
| Ink | `#0B0D17` | Dark background; text on light grounds | |
| Paper | `#F7F7F2` | Light background | |
| Surface | `#151A2E` dark, `#FFFFFF` light | Cards and sheets | |
| Line | `#262C44` dark, `#E4E6EE` light | Borders and dividers | |
| Royal | `#3557FF` | Primary actions; links on Paper | White text on it 5.3:1; on Paper 4.9:1 |
| Royal light | `#5B78FF` | Links and accents on Ink | 5.1:1 on Ink |
| Royal deep | `#1F37C4` | Pressed states, the cap's underside | |
| Gold | `#FFC83D` | Tassel, streaks, prizes, the Moon badge | Ink text on it 12.5:1. Never text on Paper |
| Survive | `#19C37D` | Survive calls and outcomes | Ink text on it 8.4:1 |
| Rug | `#FF4D4F` | Rug calls and outcomes | Ink text on it 5.9:1; white only for large bold text (3.3:1) |
| Muted | `#9AA3B8` on Ink, `#5B6275` on Paper | Secondary text | 7.7:1 and 5.6:1 |

Survive and Rug are meanings, not decoration: use them only for calls and outcomes. Royal is the brand; Gold is for achievement.

## Type

| Role | Face | Where |
|---|---|---|
| Display | Fraunces SemiBold | Screen titles, class numbers, verdict words ("Survived", "Rugged"), the wordmark |
| Interface | Inter 400, 500, 600 | Body, labels, buttons |
| Figures | JetBrains Mono 500 | Prices, percentages, addresses, countdowns, with tabular numbers |

Sizes in dp: display 34, title 24, body 16, label 14, caption 12. All three faces are Google Fonts, bundled through `@expo-google-fonts`.

## Voice

Short, plain and a little cheeky. The verbs are Survive and Rug, not bullish and bearish. Say what happened with numbers: "Liquidity fell 62% in 3 hours." It is practice, not advice: never promise returns or tell anyone to buy. Celebrate calls and streaks, not gains. No hype words (moon, 100x, LFG) in interface copy; "Moon" is only the name of the 2x badge.

| Word | Means |
|---|---|
| Class | One round: five graduates, open for calls for 12 hours |
| Graduate | A token that just left a launchpad bonding curve |
| Call | Survive or Rug, on one graduate |
| Lock | Signing your five calls with your wallet |
| Seal | Writing the lock's fingerprint on Solana |
| Reveal | The result, 24 hours after the class opens |
| The House | The rule-based caller you play against (GT Score 75 or more means Survive) |

## Motion

One signature motion, the reveal: the 24-hour price line draws left to right, the verdict word lands, and the tassel's candle turns green or red. Everything else is quiet. Respect reduced motion.

## Data credit

Every screen that shows CoinGecko data carries "Powered by Coingecko API", linked to https://www.coingecko.com/en/api/, and onchain cards add "Source: GeckoTerminal", linked to https://www.geckoterminal.com. Survive, Rug, Moon and the House's calls are labelled as Graduates' own rules.

## In code

Colours and font names: `apps/mobile/src/theme/brand.ts`.
