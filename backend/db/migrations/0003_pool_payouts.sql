-- Held-time pool payouts, and player_stats.total_won_cat including them.
-- Safe to re-run: every statement is IF [NOT] EXISTS or drop-and-recreate.

BEGIN;

-- ── Pool payouts ────────────────────────────────────────────────────────────
-- One row per HeldTimePoolPaid event. claim_pot pays each eligible player
-- at most once per round, so (round, player) is the idempotency key the
-- indexer upserts on. Amounts are token base units, like the other
-- numeric(40,0) columns.
CREATE TABLE IF NOT EXISTS pool_payouts (
    round          bigint        NOT NULL REFERENCES rounds(round),
    player         text          NOT NULL,
    recipient_ata  text          NOT NULL,
    amount         numeric(40,0) NOT NULL,
    held_seconds   bigint        NOT NULL,
    tx_signature   text          NOT NULL,
    block_time     timestamptz   NOT NULL,
    PRIMARY KEY (round, player)
);

CREATE INDEX IF NOT EXISTS pool_payouts_player_idx ON pool_payouts (player);

-- ── Player stats ────────────────────────────────────────────────────────────
-- The columns are the ones the API reads; total_won_cat is winner payouts
-- plus pool payouts. Dropping the view also drops its indexes, which are
-- recreated below. player_stats_pk is the unique index that
-- REFRESH MATERIALIZED VIEW CONCURRENTLY needs.
DROP MATERIALIZED VIEW IF EXISTS player_stats;

CREATE MATERIALIZED VIEW player_stats AS
SELECT
    e.player                                                   AS player,
    COUNT(*)::int                                              AS total_entries,
    COUNT(DISTINCT e.round)::int                               AS rounds_played,
    (
        SELECT COUNT(*)::int
        FROM rounds r
        WHERE r.winner = e.player
          AND r.status = 'settled'
    )                                                          AS rounds_won,
    (
        SELECT COALESCE(SUM(r.winner_payout), 0)
        FROM rounds r
        WHERE r.winner = e.player
          AND r.status = 'settled'
    ) + (
        SELECT COALESCE(SUM(p.amount), 0)
        FROM pool_payouts p
        WHERE p.player = e.player
    )                                                          AS total_won_cat,
    MAX(e.block_time)                                          AS last_seen
FROM entries e
GROUP BY e.player;

CREATE UNIQUE INDEX player_stats_pk  ON player_stats (player);
CREATE INDEX player_stats_wins_idx   ON player_stats (rounds_won DESC);
CREATE INDEX player_stats_cat_idx    ON player_stats (total_won_cat DESC);

-- ── Entries ─────────────────────────────────────────────────────────────────
-- entries_round_entry_unique already provides a btree on (round, entry_index).
DROP INDEX IF EXISTS entries_round_idx;

COMMIT;
