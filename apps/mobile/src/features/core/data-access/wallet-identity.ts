// How Graduates introduces itself to wallets, and which network it asks them for.

import { APP_ORIGIN } from '@graduates/shared'
import type { AppIdentity, SolanaClusterId } from '@wallet-ui/react-native-kit'

/**
 * Phantom refuses identities that are not https, and checks the site's Digital Asset Links
 * (site/public/.well-known/assetlinks.json) against the app's signing key. The icon path is
 * relative to the uri.
 */
export const WALLET_IDENTITY: AppIdentity = { name: 'Graduates', uri: APP_ORIGIN, icon: 'img/icon-512.png' }

/**
 * Signing in and locking are message signatures that touch no network, so wallets are asked for
 * mainnet. Phantom and Solflare accept that as installed; asking for devnet makes Phantom demand
 * Testnet Mode before it will even sign in.
 */
export const WALLET_CHAIN = 'solana:mainnet' as SolanaClusterId

/** The seal is the one devnet step, because the ledger program lives there. */
export const SEAL_CHAIN = 'solana:devnet' as SolanaClusterId
