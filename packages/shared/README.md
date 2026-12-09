# @graduates/shared

The game's rules, message formats, ledger layouts and API types, with no runtime dependencies. The API Worker imports it by relative path, and so will the app.

| File | Holds |
|---|---|
| `src/schedule.ts` | The class clock: class 1 opens Thu 10 Dec 2026 13:00 UTC, a class every 12 hours, calls for 12 hours, settlement at 24 hours, weeks Monday to Sunday UTC |
| `src/rules.ts` | The House (Survive at a GT Score of 75 or more), the outcome rule, the early-call multiplier, points and streaks, the slate picker and its filter tiers |
| `src/messages.ts` | The lock message, the slate hash and Sign In With Solana text, with strict parsers |
| `src/ledger.ts` | The `graduates_ledger` program id, seeds, account layouts and instruction data, matching `programs/ledger` |
| `src/api.ts` | Response types the app reads |
| `src/bytes.ts` | Hex, base58, little-endian integers and SHA-256 |

```bash
npm install
npm run typecheck
npm test
```

## Verifying a class yourself

The slate hash is SHA-256 over the UTF-8 text `{class}\n{mint 1}\n...\n{mint 5}\n{opens_at}`, with the mints sorted ascending. A lock's on-chain seal holds SHA-256 of the exact lock message the wallet signed, so anyone with the message can check it against the seal account.
