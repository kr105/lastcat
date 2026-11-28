-- Per-round burned amount (the 10% burn cut of the settled pot).
-- Nullable: rows that predate this column stay NULL; the API serializes
-- NULL as "0".
ALTER TABLE rounds ADD COLUMN IF NOT EXISTS burned numeric(40,0);
