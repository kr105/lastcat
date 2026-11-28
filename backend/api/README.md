# @lastcat/api

Read-only HTTP API for Last Cat Standing. Hono app, deployed to
Cloudflare Workers: one Worker per cluster (devnet/mainnet), each
pointing at a different Neon branch.

Portable by construction: the same Hono file runs unmodified on Node,
Bun, Deno, Vercel Functions, and Lambda. The Worker entry is just a
shim; the routes have no Cloudflare-specific dependencies except the
Neon HTTP driver (which itself is plain `fetch`).

## Endpoints

| Method | Path | Cache |
|---|---|---|
| `GET` | `/api/rounds?limit=10&cursor=<round>` | 30s + SWR |
| `GET` | `/api/rounds/:round` | 1h + SWR |
| `GET` | `/api/rounds/:round/entries` | 30s + SWR |
| `GET` | `/api/players/:pubkey` | 30s + SWR |
| `GET` | `/api/leaderboard?by=wins\|cat&limit=20` | 30s + SWR |
| `GET` | `/api/stats` | 30s + SWR |
| `GET` | `/api/health` | no cache |

All `numeric(40,0)` columns (pot amounts, seed, winner payout)
serialize as JSON **strings** to preserve u64 precision. Timestamps are
unix seconds.

## Local dev

```bash
npm install

# One-time: set DATABASE_URL for the devnet env. Wrangler prompts.
npx wrangler secret put DATABASE_URL --env devnet

# Run a local Worker. Uses the devnet env by default.
npx wrangler dev --env devnet

# Typecheck
npm run typecheck
```

## Deploy

```bash
# Devnet worker (lastcat-api-devnet.<account>.workers.dev)
npx wrangler deploy --env devnet

# Mainnet worker (api.lastcatstanding.net)
npx wrangler deploy --env mainnet
```

## Secrets

Set per environment via `wrangler secret put <NAME> --env <env>`. Never
committed to the repo.

| Secret | Notes |
|---|---|
| `DATABASE_URL` | **Pooled** Neon connection string for the matching branch. The API makes short requests, so pgBouncer pooling is the right mode here (unlike the indexer, which uses direct). |

Non-secret env vars (`CLUSTER`, `API_VERSION`) live in `wrangler.toml`.
