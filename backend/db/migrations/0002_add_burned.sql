-- Per-round burned amount (10% of the settled pot under the 70/20/10
-- split). Nullable: rounds settled before the burn upgrade have no real
-- burn and stay NULL; the API serializes NULL as "0".
ALTER TABLE rounds ADD COLUMN IF NOT EXISTS burned numeric(40,0);
