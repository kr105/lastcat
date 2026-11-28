# Database

Plain numbered SQL migrations applied with `psql`. No migration framework,
no lock‑in. Each file is idempotent-enough to be applied once per branch.

## Apply a migration

```bash
# Connection string from Neon → Project → Branch → Connection Details
# Use the *pooled* connection for apps, but the *direct* connection
# (no -pooler suffix) for DDL/migrations.
export DATABASE_URL='postgres://...@ep-xxx.us-east-1.aws.neon.tech/neondb?sslmode=require'

psql "$DATABASE_URL" -f backend/db/migrations/0001_init.sql
psql "$DATABASE_URL" -f backend/db/migrations/0002_add_burned.sql
```

## Verify

```bash
psql "$DATABASE_URL" -c '\dt'
psql "$DATABASE_URL" -c '\dm'   # materialized views
```

Expected tables: `indexer_cursor`, `rounds`, `entries`, `settlement_attempts`.
Expected MV: `player_stats`.

## Notes

- Each cluster has its own Neon branch: **`devnet`** for devnet, `main` for mainnet.
- Use the **direct** (non-pooled) connection string for DDL. Neon's
  transaction-mode pooler does not support all DDL statements cleanly.
- `player_stats` is a materialized view; the indexer refreshes it with
  `REFRESH MATERIALIZED VIEW CONCURRENTLY player_stats` every ~30s.
