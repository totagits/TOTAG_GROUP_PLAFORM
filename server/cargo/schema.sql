-- Apply once in the intended database with a migration account.
BEGIN;
CREATE SCHEMA IF NOT EXISTS cargo_parking;
CREATE TABLE IF NOT EXISTS cargo_parking.events (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id uuid NOT NULL UNIQUE,
  actor text NOT NULL,
  event jsonb NOT NULL,
  photo text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS cargo_parking_receipts
  ON cargo_parking.events ((event->>'reference')) WHERE event->>'kind'='Payment';
COMMIT;
