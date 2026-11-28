# @lastcat/api

Read-only HTTP API for Last Cat Standing. Hono app, deployed to
Cloudflare Workers: one Worker per cluster (devnet/mainnet), each
pointing at a different Neon branch.

`src/index.ts` exports the Hono app as the Worker entry. Routes depend
only on Hono and the Neon HTTP driver (plain `fetch`); config comes from
Worker bindings, so another runtime needs a Hono adapter and its own way
to supply `DATABASE_URL`, `CLUSTER` and `API_VERSION`.

## Endpoints

| Method | Path | Cache |
|---|---|---|
| `GET` | `/api/rounds?limit=10&cursor=<round>` | 30s + SWR |
| `GET` | `/api/rounds/:round` | 1h browser, 24h edge |
| `GET` | `/api/rounds/:round/entries?limit=50&before=<entry_index>` | 30s + SWR |
| `GET` | `/api/players/:pubkey` | 30s + SWR |
| `GET` | `/api/leaderboard?by=wins\|cat&limit=20` | 30s + SWR |
| `GET` | `/api/stats` | 30s + SWR |
| `GET` | `/api/health` | no cache |

"30s + SWR" is `max-age=30, stale-while-revalidate=300`. `/api/rounds`
and `/api/rounds/:round` return settled rounds only; `/entries` serves any
round, including the live one. Limits are clamped: rounds 1 to 50,
entries 1 to 200, leaderboard 1 to 100.

All `numeric(40,0)` columns (pot amounts, seed, winner payout, burned,
lifetime winnings) serialize as JSON **strings** to preserve u64
precision. Timestamps are unix seconds.

## Local dev

```bash
npm install

# One-time: set DATABASE_URL for the devnet env. Wrangler prompts.
npx wrangler secret put DATABASE_URL --env devnet

# Run a local Worker against the devnet env.
npm run dev

# Typecheck
npm run typecheck
```

## Deploy

```bash
# Devnet worker (lastcat-api-devnet.<account>.workers.dev)
npm run deploy:devnet

# Mainnet worker (api.lastcatstanding.net)
npm run deploy:mainnet
```

Always deploy with an env: a bare `wrangler deploy` publishes a third
worker named `lastcat-api` with no `CLUSTER` or `API_VERSION` vars.

## Secrets

Set per environment via `wrangler secret put <NAME> --env <env>`. Never
committed to the repo.

| Secret | Notes |
|---|---|
| `DATABASE_URL` | **Pooled** Neon connection string for the matching branch. The API makes short requests, so pgBouncer pooling is the right mode here (unlike the indexer, which uses direct). |

Non-secret env vars (`CLUSTER`, `API_VERSION`) live in `wrangler.toml`.
