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
| Results (`/class/{id}`) | Any class: your calls against the House, each outcome with its 24-hour price path and liquidity pulls, links to the slate, the outcomes and your seal on Solana Explorer, and once it settles, a share card |
| Boards (`/boards`) | The global and Seeker leagues by week, by class and over Season 1, with your own rank pinned |
| Me (`/me`) | Sign in with Solana, your `.skr` name, your Seeker league standing (checked by the server on mainnet right after sign-in, and again on request), streak, record against the House and class history |
| Notifications (`/settings/notifications`) | Push on or off, what to send, quiet hours in your own time and a test push |
| Data sources (`/me/sources`) | Every CoinGecko endpoint the game uses, the rules and the attribution |
| Privacy and Terms (`/me/privacy`, `/me/terms`) | The privacy policy and terms of use, the same text the API serves at `/privacy` and `/terms` |
| Delete my data (in Me) | After a confirmation, deletes everything the server holds about the wallet, then the session, push registration and widget data on the phone |

Every route is also a deep link: `graduates://class/current`, `graduates://class/{id}`, `graduates://reveal/{id}`,
`graduates://boards` and `graduates://settings/notifications`. The three tabs sit at the bottom of a root stack; every
other route is a screen of that stack, because a hidden tab cannot be navigated to.

## Home-screen widget and share card

Two widgets, built with `react-native-android-widget`: a 4x2 with the open class, your status ("Make your calls" or "Locked: 3 Survive, 2 Rug"), the early-call window or lock time, your last result, your streak and the "Data: Coingecko API" line; and a 2x2 with the class, status and streak. Tapping a widget opens the open class; the data line opens Data sources. The widget reads the API with the stored session, shows absolute times so it stays true between refreshes, and keeps the last good read for when the phone is offline. It refreshes when the app opens or comes back to the foreground, after a lock, sign-in or sign-out, when a push arrives with the app open, and every 30 minutes (Android's minimum). "Add the home-screen widget" in Me asks the launcher to add it.

The widget component opts out of the React Compiler (`'use no memo'`): the widget library calls it as a plain function, outside React's renderer, where the compiler's memoization hook is not allowed.

A settled class you locked has "Share your result": a square image of your call against each outcome, your score and the House's, with the Coingecko attribution, sent to the Android share sheet. In development builds, Settings, Previews shows both widgets with live data and the share card with sample data.

## Push notifications

Android channels (`classes`, `reminders`, `prizes`, `general`) are created at start, before any push can arrive. The
app asks for notifications after the first lock, or from Notifications in Me. A push carries an app path in
`data.url`; only the game's own screens can be opened this way. While the app runs, the response listener opens
it. When the tap launches a closed app (Firebase shows the notification itself, and the tap arrives as a normal
launch), the start route (`src/app/index.tsx`) redirects to the push's screen instead of the Class tab. It decides
once, because acting on a push clears it and the hook then reads null; following that flip used to land on the
Class tab. Every path logs a `[graduates-push]` line, which release builds write to logcat. The device re-registers
on start when its token, time zone or UTC offset changed, and signing out turns pushes off for that wallet on this phone.

## Run it

This app needs a development build (it uses native modules, so Expo Go cannot run it).

```bash
npm install
npx expo start --dev-client
```

Builds run on EAS: `eas build -p android --profile development` for the development client, and `--profile preview`
for a release-mode APK with the JavaScript bundled (what players get, minus store signing details). Each profile reads
its own EAS environment. Android builds are arm64-v8a only (`expo-build-properties`): the dApp Store requires it and
every target phone is arm64. The Firebase config, `google-services.json`, is not in git: cloud builds read it from the
secret `GOOGLE_SERVICES_JSON` file variable, and local builds need a copy in this folder.

Installing a preview build over the development build keeps the app's data (both are signed with the same EAS key),
but Metro no longer applies until the development build is installed again.

To test a push while the app is not running, background it and kill the process (`adb shell am kill
app.graduates.mobile`). A force-stopped app receives no pushes at all on Android. A development build opens its
launcher when started from a notification, so test that case on a preview or release build.
