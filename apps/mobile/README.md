# Graduates app

The Android app for Graduates: Expo SDK 58, React Native and Expo Router, with Mobile Wallet Adapter through
[`@wallet-ui/react-native-kit`](https://wallet-ui.dev/). It talks only to the Graduates API and the player's wallet; it
never calls CoinGecko and ships no key. The game's rules and API types come from
[`packages/shared`](../../packages/shared).

It started from the official solana-mobile `expo-kit-wallet` template. The wallet tools, the cluster setting and the
theme switch are the template's; the game itself (everything under `src/features/game`, `src/features/push`,
`src/features/api` and the tab routes) was written for Graduates.

## Screens

| Tab or route | What it does |
|---|---|
| Class (`/class`) | The open class: five graduates as a swipe deck with CoinGecko evidence frozen at T0, the early-call multiplier, the lock sheet (one free `signMessages` signature), then the locked view with an optional seal on devnet |
| Practice (`/class/practice`) | Five settled graduates from the last 72 hours, with instant results |
| Results (`/class/{id}`) | Any class: your calls against the House, each outcome with its 24-hour price path and liquidity pulls, and links to the slate, the outcomes and your seal on Solana Explorer |
| Boards (`/boards`) | The global and Seeker leagues by week, by class and over Season 1, with your own rank pinned |
| Me (`/me`) | Sign in with Solana, your `.skr` name, your Seeker league standing (checked by the server on mainnet right after sign-in, and again on request), streak, record against the House and class history |
| Notifications (`/settings/notifications`) | Push on or off, what to send, quiet hours in your own time and a test push |
| Data sources (`/me/sources`) | Every CoinGecko endpoint the game uses, the rules and the attribution |

Every route is also a deep link: `graduates://class/current`, `graduates://class/{id}`, `graduates://reveal/{id}`,
`graduates://boards` and `graduates://settings/notifications`. The three tabs sit at the bottom of a root stack; every
other route is a screen of that stack, because a hidden tab cannot be navigated to.

## Push notifications

Android channels (`classes`, `reminders`, `prizes`, `general`) are created at start, before any push can arrive. The
app asks for notifications after the first lock, or from Notifications in Me. A push carries an app path in
`data.url`; tapping it opens that screen when the app is open or in the background, and on a cold start the app
reads the push that launched it. Only the game's own screens can be opened this way. The device re-registers on start when its token, time zone or UTC offset changed,
and signing out turns pushes off for that wallet on this phone.

## Run it

This app needs a development build (it uses native modules, so Expo Go cannot run it).

```bash
npm install
npx expo start --dev-client
```

Builds run on EAS (`eas build -p android --profile development` or `--profile preview`). The Firebase config,
`google-services.json`, is not in git: cloud builds read it from the `GOOGLE_SERVICES_JSON` file variable, and local
builds need a copy in this folder.

To test a push while the app is not running, background it and kill the process (`adb shell am kill
app.graduates.mobile`). A force-stopped app receives no pushes at all on Android. A development build opens its
launcher when started from a notification, so test that case on a preview or release build.
