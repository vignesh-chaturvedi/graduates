// The privacy policy and terms of use. One text, shown in the app and served as web pages by the
// API Worker (/privacy and /terms), so the two can never disagree. Keep it true to what the code does.

export type LegalSection = { heading: string; paragraphs: string[] };
export type LegalDoc = { title: string; updated: string; intro: string; sections: LegalSection[] };

export const LEGAL_UPDATED = '10 December 2026';
export const LEGAL_CONTACT_URL = 'https://github.com/vignesh-chaturvedi/graduates/issues';

export const PRIVACY: LegalDoc = {
  title: 'Privacy Policy',
  updated: LEGAL_UPDATED,
  intro:
    'Graduates is a free game: every 12 hours you call five newly graduated Solana tokens Survive or Rug. This policy says what the app and its server keep, why, who else handles it, and how to delete it. There are no accounts beyond your wallet address, and no ads.',
  sections: [
    {
      heading: 'What we keep',
      paragraphs: [
        'Your wallet address, when you sign in with your wallet. It identifies you in the game and on the boards.',
        'The sign-in and lock messages you sign, your calls and when you locked them, and your scores and streak. They decide your results and rankings.',
        'If you seal your calls on Solana devnet: the transaction signature and when the seal landed.',
        'If you turn on notifications: your device push token, the notification types you chose, your quiet hours and your time zone.',
        'Your primary .skr name and, if your wallet holds one, the Seeker Genesis Token it claimed for the Seeker league. Both are public Solana data that we look up.',
        'Your IP address, to rate-limit sign-in and the devnet SOL drip.',
      ],
    },
    {
      heading: 'What we do not collect',
      paragraphs: [
        'No email, name, phone number, contacts, location or photos. No advertising or analytics SDKs, and no tracking across apps or websites.',
      ],
    },
    {
      heading: 'On your phone',
      paragraphs: [
        'The app stores your session, your notification setup and the widget\'s last data on your phone. Signing out removes the session; deleting your data removes the rest.',
      ],
    },
    {
      heading: 'Who else handles data',
      paragraphs: [
        'Cloudflare runs our server and database.',
        'Expo and Google Firebase Cloud Messaging deliver push notifications. They receive your push token and the text of each notification.',
        'Our Solana RPC providers (currently Helius) receive your wallet address when we look up your Genesis Token and .skr name, and when we check your seal.',
        'CoinGecko supplies the market data. We send CoinGecko nothing about you.',
        'Your wallet app signs for you and sends your seal transactions to Solana.',
        'We do not sell your data or share it for advertising.',
      ],
    },
    {
      heading: 'On the blockchain',
      paragraphs: [
        'A seal on Solana devnet holds your wallet address and a hash of your signed calls. Anything on a blockchain is public and permanent: we cannot delete it. You can close your own seal account with your wallet a week after its class settles.',
      ],
    },
    {
      heading: 'How long we keep it',
      paragraphs: [
        'Your game data stays until you delete it. Sessions expire after 30 days. Push records are deleted after 30 days. IP addresses are deleted within 7 days.',
      ],
    },
    {
      heading: 'Delete your data',
      paragraphs: [
        'In the app, go to Me and tap Delete my data. It removes your player record, calls, scores, streak, sessions, notification settings, push token and drip records from our server at once. It cannot be undone. Seals already on Solana stay there.',
      ],
    },
    {
      heading: 'Age',
      paragraphs: ['Graduates is for adults. We do not knowingly collect data from anyone under 18.'],
    },
    {
      heading: 'Changes and contact',
      paragraphs: [
        'We post changes here with a new date. For questions, open an issue on the Graduates repository on GitHub.',
      ],
    },
  ],
};

export const TERMS: LegalDoc = {
  title: 'Terms of Use',
  updated: LEGAL_UPDATED,
  intro: 'These terms apply when you use Graduates. By using it, you agree to them.',
  sections: [
    {
      heading: 'The game',
      paragraphs: [
        'Graduates is a free game. Every 12 hours it serves a class of five tokens that just graduated from a Solana launchpad. You call each one Survive or Rug, and the result comes 24 hours after the class opens. Nothing is bought, sold or wagered in the app.',
      ],
    },
    {
      heading: 'Not financial advice',
      paragraphs: [
        'Graduates is for practice and entertainment. Nothing in it is financial, investment or trading advice, or a recommendation to buy or sell any token. New tokens are extremely risky, and many lose all their value.',
      ],
    },
    {
      heading: 'Data and outcomes',
      paragraphs: [
        'Card evidence and outcomes come from CoinGecko data (onchain data from GeckoTerminal) and can be delayed, incomplete or wrong. Survive, Rug, Moon and the House\'s calls are Graduates\' own rules applied to that data, published in the app under Data sources.',
        'Results are final once a class settles. We may correct a result if the data was wrong or a rule was misapplied.',
      ],
    },
    {
      heading: 'Your wallet',
      paragraphs: [
        'You sign in and lock calls with your own wallet, and you are responsible for it and its keys. Signing in and locking are free signatures. Sealing sends a transaction on Solana devnet, whose SOL has no monetary value.',
      ],
    },
    {
      heading: 'Fair play',
      paragraphs: [
        'Play as one person. The Seeker league counts one entry per Seeker Genesis Token. Do not use bots, scripts or many wallets to gain an advantage, and do not interfere with the service. We may remove scores or players that break these rules.',
      ],
    },
    {
      heading: 'Prizes',
      paragraphs: [
        'Any prizes are governed by separate prize terms, shown in the app before they start. No purchase is ever needed, and prizes may not be available everywhere.',
      ],
    },
    {
      heading: 'No endorsement',
      paragraphs: [
        'Graduates is independent. It is not made, endorsed or sponsored by CoinGecko, Solana Mobile or the Solana Foundation, or by any token, launchpad or exchange shown in it.',
      ],
    },
    {
      heading: 'The service',
      paragraphs: [
        'Graduates is provided as is, without warranties. We may change, pause or end the game, the rules for classes not yet open, or these terms; changes apply from when they are posted. As far as the law allows, we are not liable for any loss that comes from using Graduates.',
      ],
    },
    {
      heading: 'Age',
      paragraphs: ['You must be at least 18 to use Graduates.'],
    },
    {
      heading: 'Contact',
      paragraphs: ['For questions, open an issue on the Graduates repository on GitHub.'],
    },
  ],
};
