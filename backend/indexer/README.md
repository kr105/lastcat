# @lastcat/indexer

Long-running Node process that keeps Postgres in sync with on-chain events
emitted by the last-cat-standing Anchor program, and optionally runs the
settlement bot that calls `claim_pot` on expired rounds, the round
scheduler, and the Telegram announcer.

One process per cluster (devnet/mainnet).

## Layout

```
backend/indexer/
├── src/
│   ├── index.ts           # Entrypoint: config, DB, backfill, then live + reconcile loops
│   ├── config.ts          # Env var loading (fail-fast)
│   ├── db.ts              # Postgres pool + per-transaction client checkout
│   ├── cursor.ts          # Per-cluster restart cursor + health heartbeat
│   ├── rpc.ts             # Resilient fetch wrapper: retries, devnet-only fallback
│   ├── fetch.ts           # Signature -> decoded events, shared by all three paths
│   ├── events.ts          # BorshEventCoder-based event decoder
│   ├── writer.ts          # Idempotent event -> database writer
│   ├── backfill.ts        # Ordered walk of every signature after the cursor
│   ├── live.ts            # onLogs WebSocket subscription
│   ├── reconcile.ts       # Periodic sweep that fills gaps the WebSocket dropped
│   ├── cranker.ts         # Settlement bot: claim_pot, optional start_round
│   ├── scheduler.ts       # Starts rounds at fixed UTC times
│   ├── announcer.ts       # Round announcements, deduplicated across paths
│   ├── telegram.ts        # Telegram Bot API client
│   ├── idl.json           # Frozen copy of target/idl/last_cat_standing.json
│   ├── events.test.ts     # Offline round-trip tests for the decoder
│   └── cranker.test.ts    # Pool ordering, RoundStats decode, settlement reservation
├── Dockerfile
├── package.json
├── tsconfig.json
└── .env.example
```

## Scripts

```bash
npm install
npm run typecheck          # tsc --noEmit (src only; tests run under tsx)
npm test                   # offline decoder + cranker tests
npm run sync-idl           # copy target/idl/last_cat_standing.json → src/idl.json
npm run build              # compile to dist/
npm run dev                # tsx watch src/index.ts
npm run start              # node dist/index.js (production)
```

## IDL sync workflow

The IDL is **frozen** at `src/idl.json` so the deployed container does not
need the Anchor build artifacts at runtime. When the program's `#[event]`
structs change:

1. `cd <repo root>`
2. `anchor build` (regenerates `target/idl/last_cat_standing.json`)
3. `cd backend/indexer && npm run sync-idl`
4. `npm test`: the tests will fail loudly if the shape drifted in a way
   the decoder can't handle.
5. Commit the updated `src/idl.json` alongside the program changes.

The offline tests use `@coral-xyz/borsh` layouts to construct canonical
Anchor event payloads in-process, so they catch drift without needing a
devnet round-trip.

## Environment

See `.env.example` for every variable and its default. Required:

- `CLUSTER`: `devnet` | `mainnet`
- `HELIUS_RPC_URL`, `HELIUS_RPC_WS_URL`
- `PROGRAM_ID`, `TOKEN_MINT`
- `DATABASE_URL`: **direct** (non-pooled) Neon connection string for this
  cluster's branch, with migrations through `0003` applied
  (see `backend/db/README.md`)

Optional (all off by default):

- `ENABLE_SETTLEMENT_BOT=true` to run the settlement bot,
  `ENABLE_AUTO_START_ROUND=true` to also let it start the next round
- `ENABLE_SCHEDULER=true` + `SCHEDULED_STARTS_UTC` to start rounds at
  fixed UTC times
- `OPERATOR_HOT_KEY_B58` or `OPERATOR_HOT_KEY_PATH`: required by the bot
  and the scheduler
- `ENABLE_TELEGRAM_BOT=true` + `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`
  for announcements
