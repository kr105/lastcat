# Database

Plain numbered SQL migrations applied with `psql`. No migration framework,
no lock-in. Apply each file once per branch, in order. 0001 uses plain
`CREATE` statements and fails if re-run; 0002 and 0003 are safe to re-run.

## Apply a migration

```bash
# Connection string from Neon → Project → Branch → Connection Details
# Use the *pooled* connection for apps, but the *direct* connection
# (no -pooler suffix) for DDL/migrations.
export DATABASE_URL='postgres://...@ep-xxx.us-east-1.aws.neon.tech/neondb?sslmode=require'

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/db/migrations/0001_init.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/db/migrations/0002_add_burned.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/db/migrations/0003_pool_payouts.sql
```

Apply 0003 before deploying an indexer that indexes `HeldTimePoolPaid`:
the writer inserts into `pool_payouts` in the same transaction as the
round's other events, so a missing table fails the whole settlement write.

An indexer whose cursor is already past some HeldTimePoolPaid events does
not revisit them on its own. To store them, reset the cursor and restart
the indexer; it re-walks the program's history from the first
transaction, and the writer is idempotent, so existing rows are unchanged:

```bash
psql "$DATABASE_URL" -c "UPDATE indexer_cursor SET last_signature = NULL, last_slot = NULL WHERE cluster = 'mainnet'"
```

## Verify

```bash
psql "$DATABASE_URL" -c '\dt'
psql "$DATABASE_URL" -c '\dm'   # materialized views
```

Expected tables: `indexer_cursor`, `rounds`, `entries`, `pool_payouts`,
`settlement_attempts`.
Expected MV: `player_stats`.

## Notes

- Each cluster has its own Neon branch: **`devnet`** for devnet, `main` for mainnet.
- Use the **direct** (non-pooled) connection string for DDL. Neon's
  transaction-mode pooler does not support all DDL statements cleanly.
- `player_stats` is a materialized view; the indexer refreshes it with
  `REFRESH MATERIALIZED VIEW CONCURRENTLY player_stats` every ~30s.
  `total_won_cat` is winner payouts plus held-time pool payouts.
