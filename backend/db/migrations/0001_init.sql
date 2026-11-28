-- Last Cat Standing: initial schema
-- Applies to: Neon Postgres, one branch per cluster (`devnet`, `main`)

BEGIN;

-- ── Indexer cursor ──────────────────────────────────────────────────────────
-- One row per cluster. The indexer advances (last_signature, last_slot) as it
-- catches up to the chain and bumps updated_at as a heartbeat. Each cluster
-- has its own Neon branch, so a branch normally holds a single row; the
-- cluster column labels it but does not stop an indexer configured for the
-- wrong cluster from writing here.
CREATE TABLE indexer_cursor (
    cluster         text         PRIMARY KEY,
    last_signature  text,
    last_slot       bigint,
    updated_at      timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT indexer_cursor_cluster_valid
        CHECK (cluster IN ('devnet', 'mainnet'))
);

-- ── Rounds ──────────────────────────────────────────────────────────────────
-- A row is inserted with status='active' when RoundStarted fires, and
-- updated to status='settled' with all the winner/payout columns populated
-- when RoundWon fires. numeric(40,0) safely holds any u64 token amount
-- (base units).
CREATE TABLE rounds (
    round                       bigint       PRIMARY KEY,
    status                      text         NOT NULL,
    winner                      text,
    winner_payout               numeric(40,0),
    seed_amount                 numeric(40,0),
    final_pot                   numeric(40,0),
    total_entries               int,
    unique_players              int,
    started_at                  timestamptz,
    ended_at                    timestamptz,
    duration_sec                int,
    started_tx_signature        text,
    winning_entry_tx_signature  text,
    claim_tx_signature          text,
    CONSTRAINT rounds_status_valid
        CHECK (status IN ('active', 'settled')),
    CONSTRAINT rounds_settled_has_winner
        CHECK (status = 'active' OR winner IS NOT NULL),
    CONSTRAINT rounds_settled_has_payout
        CHECK (status = 'active' OR winner_payout IS NOT NULL)
);

CREATE INDEX rounds_ended_at_idx
    ON rounds (ended_at DESC NULLS LAST)
    WHERE status = 'settled';

-- ── Entries ─────────────────────────────────────────────────────────────────
-- One row per KeyPurchased event. Primary source for live feed history and
-- for the player_stats materialized view.
CREATE TABLE entries (
    tx_signature   text          PRIMARY KEY,
    round          bigint        NOT NULL REFERENCES rounds(round),
    player         text          NOT NULL,
    entry_index    int           NOT NULL,
    pot_amount     numeric(40,0) NOT NULL,
    timer_reset    int           NOT NULL,
    new_deadline   timestamptz   NOT NULL,
    slot           bigint        NOT NULL,
    block_time     timestamptz   NOT NULL,
    CONSTRAINT entries_round_entry_unique
        UNIQUE (round, entry_index)
);

CREATE INDEX entries_round_idx  ON entries (round, entry_index);
CREATE INDEX entries_player_idx ON entries (player);
CREATE INDEX entries_time_idx   ON entries (block_time DESC);

-- ── Settlement bot dedup ────────────────────────────────────────────────────
-- Dedup for claim_pot. The settlement bot writes a row with status='sent'
-- before broadcasting, moves it to 'confirmed' on success, or 'failed' if
-- the chain rejects. PK (cluster, round) keeps one row per round: 'failed'
-- and stale 'sent' rows can be retried, 'confirmed' is terminal.
CREATE TABLE settlement_attempts (
    cluster       text         NOT NULL,
    round         bigint       NOT NULL,
    tx_signature  text,
    status        text         NOT NULL,
    created_at    timestamptz  NOT NULL DEFAULT now(),
    updated_at    timestamptz  NOT NULL DEFAULT now(),
    PRIMARY KEY (cluster, round),
    CONSTRAINT settlement_attempts_cluster_valid
        CHECK (cluster IN ('devnet', 'mainnet')),
    CONSTRAINT settlement_attempts_status_valid
        CHECK (status IN ('sent', 'confirmed', 'failed'))
);

-- ── Player stats (materialized view) ────────────────────────────────────────
-- Refreshed by the indexer every ~30s. A MV (not a regular view) so
-- /api/leaderboard stays cheap under load.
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
    )                                                          AS total_won_cat,
    MAX(e.block_time)                                          AS last_seen
FROM entries e
GROUP BY e.player;

-- Unique index required for CONCURRENTLY refreshes (so /api/leaderboard
-- never sees a half-refreshed view).
CREATE UNIQUE INDEX player_stats_pk  ON player_stats (player);
CREATE INDEX player_stats_wins_idx   ON player_stats (rounds_won DESC);
CREATE INDEX player_stats_cat_idx    ON player_stats (total_won_cat DESC);

COMMIT;
