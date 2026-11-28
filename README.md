# Last Cat Standing

A last-player-wins countdown game for the CatCoin ($CATCOIN) token on Solana.
Every entry resets a shrinking timer; when it reaches zero, the last player in
takes most of the pot. The game ran on mainnet and is now archived.

This repository holds the whole product: the on-chain program, the indexer and
settlement bot, the read API and the web app.

| | |
|-|-|
| Site | https://lastcatstanding.net |
| Program (mainnet) | `9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286` |
| Token mint | `5gTPspC2ricuGWiYQ4Ghausg8fsq7uCrGgSVACatcoin` (Token-2022) |
| First mainnet deploy | April 2026 |
| Status | Archived |

> **Archived.** The game is no longer running rounds. The code is kept here as
> a reference; the on-chain program and its history remain on mainnet.

## How the game works

1. An operator starts a round. Everything in the seed vault above a 1,000
   $CATCOIN reserve becomes the opening pot.
2. Anyone enters by paying a fixed fee of 1,000 $CATCOIN. That player becomes
   the "last cat".
3. The first entry sets a 3-minute deadline. Each later entry resets it to a
   shorter one: the extension decays 12% per entry, down to a 5-second floor.
4. When the deadline passes, anyone can settle the round. The pot is split:

   | Share | Goes to |
   |-|-|
   | 60% | The winner (last player to enter) |
   | 20% | Held-time pool: the top 5 players by time spent as last cat, excluding the winner |
   | 10% | Seed for the next round |
   | 10% | Burned (real SPL supply reduction) |

The seed share is computed as the remainder, so rounding dust never gets stuck
in the vault. When no player qualifies for the held-time pool, its 20% rolls
into the seed as well.

## Architecture

```
                    ┌────────────────────────┐
  wallets ────────► │  Anchor program (Rust) │ ◄──── settlement bot (claim_pot, start_round)
                    └───────────┬────────────┘
                                │ events in transaction logs
                                ▼
                    ┌────────────────────────┐
                    │  Indexer (Node.js)     │  live subscription + reconcile + backfill
                    └───────────┬────────────┘
                                ▼
                         Postgres (Neon)
                                ▲
                    ┌───────────┴────────────┐
                    │  API (Cloudflare       │ ◄──── web app (SvelteKit, static)
                    │  Workers, Hono)        │
                    └────────────────────────┘
```

The web app reads live game state straight from the chain over RPC and
WebSocket, and uses the API only for history, leaderboards and stats.

## Repository layout

| Path | What it is |
|-|-|
| `programs/last-cat-standing/` | The Anchor program. Everything is in `src/lib.rs`. |
| `tests/` | Integration tests for the program (TypeScript, ts-mocha). |
| `backend/indexer/` | Indexer, settlement bot, round scheduler and Telegram announcer. |
| `backend/api/` | Read-only HTTP API on Cloudflare Workers. |
| `backend/db/` | Plain SQL migrations for Postgres. |
| `app/` | SvelteKit web app, built as a static site. |
| `ops/scripts/` | Operator scripts for devnet bring-up and mainnet operations. |
| `docs/` | Mainnet deploy and operations runbook. |

## On-chain program

Written in Rust with Anchor 0.32. Start reading at
[`programs/last-cat-standing/src/lib.rs`](programs/last-cat-standing/src/lib.rs).

### Instructions

| Instruction | Who can call it | What it does |
|-|-|-|
| `initialize_game` | A hardcoded operator | Creates the game state and the two vaults for the official mint. |
| `deposit` | Anyone | Adds tokens to the pot while a round's timer is running, otherwise to the seed vault. |
| `start_round` | Any of the 3 operators | Moves the seed above the 1,000 $CATCOIN reserve into the pot and opens the round. Fails if the seed is below the reserve. |
| `enter_round` | Anyone | Pays the entry fee, becomes the last cat and resets the deadline. |
| `claim_pot` | Anyone | Settles an expired round: pays the winner and the held-time pool, burns, and reseeds. |
| `rotate_operators` | 2 of the 3 operators | Replaces the operator keys, to recover from a compromised hot key. |

### Design decisions

- **Single mint, no runtime configuration.** The mint, fee split and timer
  parameters are compile-time constants, checked with `const` assertions.
  Nothing economic can be changed without a program upgrade.
- **Vaults are PDAs.** The pot and the seed live in token accounts owned by the
  program. Only program instructions can move them; operator keys cannot,
  short of a program upgrade signed by the upgrade authority.
- **Balances are read, not trusted.** After every transfer the program re-reads
  the vault balance instead of relying on its cached counters.
- **Permissionless settlement.** `claim_pot` can be called by anyone, so a round
  still pays out if the operator's bot is down.
- **Token-2022 extension allowlist.** `initialize_game` rejects mints with
  extensions that could move, freeze or tax game funds; only metadata and group
  extensions are accepted.
- **Bounded held-time board.** Time spent as last cat is tracked on-chain in a
  fixed 6-slot board, so settlement cost does not grow with the number of
  players.

### Accounts and events

- Accounts: `GameState` (one per mint) and `RoundStats` (held-time board).
- Events: `RoundStarted`, `KeyPurchased`, `RoundWon`, `HeldTimePoolPaid`.

## Indexer and settlement bot

A long-running Node.js process, one per cluster, in
[`backend/indexer/`](backend/indexer/). It keeps Postgres in sync with the
program's events through three paths that share one idempotent writer:

| Path | File | Purpose |
|-|-|-|
| Live | `src/live.ts` | Subscribes to the program's logs over WebSocket and applies each event as it confirms. |
| Reconcile | `src/reconcile.ts` | Every 30 seconds, re-fetches recent signatures and fills anything the WebSocket dropped or delivered out of order. |
| Backfill | `src/backfill.ts` | On start, walks every signature after the saved cursor in chronological order. |

Only the backfill path advances the cursor, so a restart can never skip a gap.
Because writes are idempotent, the same event arriving through two paths is
harmless.

The same process also runs:

- **Settlement bot** (`src/cranker.ts`): calls `claim_pot` when a round expires
  and, optionally, `start_round` for the next one.
- **Scheduler** (`src/scheduler.ts`): starts rounds at fixed UTC times.
- **Announcer** (`src/announcer.ts`, `src/telegram.ts`): posts round events to
  Telegram, deduplicated across the live and reconcile paths.

RPC and WebSocket access goes through Helius.

## API

A read-only Hono app on Cloudflare Workers, in [`backend/api/`](backend/api/).

| Route | Returns |
|-|-|
| `GET /api/health` | Database liveness and indexer lag |
| `GET /api/rounds` | Past rounds, cursor-paginated |
| `GET /api/rounds/:round` | One round |
| `GET /api/rounds/:round/entries` | Entries of a round |
| `GET /api/players/:pubkey` | A player's history and totals |
| `GET /api/leaderboard` | Top players |
| `GET /api/stats` | Lifetime totals |

## Web app

SvelteKit 2 with Svelte 5, built as a static site, in [`app/`](app/). It talks
to wallets through Wallet Standard, checks balances before building a
transaction, and subscribes to the game account, the vaults and the program
logs for live updates.

## Development

### Requirements

- Rust 1.89 (pinned in `rust-toolchain.toml`)
- Solana CLI (provides `cargo-build-sbf` and `solana-test-validator`) and
  Anchor 0.32.1
- Node.js and npm
- A local keypair at `~/.config/solana/id.json` (`solana-keygen new`)

### Program

```bash
npm install
anchor test -- --features testing   # builds, then runs the integration suite (~10 min)
```

The `testing` feature swaps the official mint and operator keys for test keys.
The ones the suite signs with are inlined in the test file, so it needs no
other key files. The mainnet build never uses the feature: with Solana CLI
4.0.2, `anchor build` reproduces the deployed program byte for byte.

### Indexer

```bash
cd backend/indexer
npm install
cp .env.example .env    # fill in RPC URLs, program id, mint and DATABASE_URL
npm run dev
npm test                # offline decoder and settlement tests
```

### API

```bash
cd backend/api
npm install
npm run dev             # local Worker against the devnet environment
```

### Web app

```bash
cd app
npm install
cp .env.example .env.devnet   # devnet RPC, program id and mint
npm run dev:devnet
npm run test
```

### Database

Migrations are plain SQL files applied with `psql`. See
[`backend/db/README.md`](backend/db/README.md).

## Disclaimer

This is an on-chain game played with a token. Entering a round can lose the
whole entry fee. Nothing here is financial advice.

## License

Copyright © 2026 Carlos Pizarro. All rights reserved.

This is not open source software. The source code is published for reference
only. No license is granted to use, copy, modify or distribute it, in whole or
in part, without prior written permission from the author.
