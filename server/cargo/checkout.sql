BEGIN;
CREATE TABLE IF NOT EXISTS cargo_parking.checkouts(
 ticket text NOT NULL, prior_paid integer NOT NULL, amount integer NOT NULL CHECK(amount>0),
 wallet text NOT NULL, order_id text PRIMARY KEY, link text UNIQUE NOT NULL,
 code text NOT NULL, owner_id text, payment text UNIQUE, created_at timestamptz DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS open_parking_checkout ON cargo_parking.checkouts(ticket) WHERE payment IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS parking_pass ON cargo_parking.events ((event->>'pass'));
CREATE INDEX IF NOT EXISTS parking_event_id ON cargo_parking.events ((event->>'id'));
COMMIT;
