CREATE TABLE IF NOT EXISTS service_clients(
 id text PRIMARY KEY,email text NOT NULL UNIQUE, name text NOT NULL,password_hash text NOT NULL);
CREATE TABLE IF NOT EXISTS service_sessions(
 digest text PRIMARY KEY,client text NOT NULL REFERENCES service_clients(id), expires bigint NOT NULL);
CREATE TABLE IF NOT EXISTS service_orders(
 id text PRIMARY KEY,client text NOT NULL REFERENCES service_clients(id),area text NOT NULL,sku text NOT NULL,
 cents integer NOT NULL CHECK(cents>0),brief text NOT NULL,created bigint NOT NULL,
 stage text NOT NULL CHECK(stage IN ('review','approved','working','delivered','closed','declined')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','failed','paid')),
 link text UNIQUE, code text, wallet text, owner_id text, provider_id text UNIQUE, paid_at bigint,
 progress integer NOT NULL DEFAULT 0, completed bigint, suspended integer NOT NULL DEFAULT 0,
 slot text,booking text,feedback text NOT NULL DEFAULT '', UNIQUE(slot),
 CHECK(status!='paid' OR (provider_id IS NOT NULL AND paid_at IS NOT NULL AND wallet IS NOT NULL AND link IS NOT NULL)));
CREATE INDEX IF NOT EXISTS service_by_client ON service_orders(client,created);
CREATE INDEX IF NOT EXISTS service_by_area ON service_orders(area,created);
CREATE UNIQUE INDEX IF NOT EXISTS service_single_enrolment ON service_orders(client,sku) WHERE sku IN ('basics','practical');
CREATE TABLE IF NOT EXISTS service_files(
 id text PRIMARY KEY, order_id text REFERENCES service_orders(id) NOT NULL, filename text NOT NULL, actor text NOT NULL,
 mime text NOT NULL, data bytea NOT NULL, created bigint NOT NULL);
CREATE INDEX IF NOT EXISTS service_files_by_order ON service_files(order_id);
CREATE TABLE IF NOT EXISTS service_events(
 id text PRIMARY KEY, order_id text NOT NULL REFERENCES service_orders(id),actor text NOT NULL,action text NOT NULL,created bigint NOT NULL);
CREATE INDEX IF NOT EXISTS service_history ON service_events(order_id,created);
CREATE TABLE IF NOT EXISTS service_hours(
 hour_start text PRIMARY KEY, order_id text NOT NULL REFERENCES service_orders(id));

CREATE TABLE IF NOT EXISTS service_director_invite(
 login text PRIMARY KEY, digest text UNIQUE, expires bigint NOT NULL,
 staff_id integer UNIQUE, accepted bigint);

CREATE TABLE IF NOT EXISTS service_grants(
 order_id text PRIMARY KEY REFERENCES service_orders(id), actor text NOT NULL,
 reason text NOT NULL, created bigint NOT NULL);
CREATE TABLE IF NOT EXISTS service_simulations(
 id text PRIMARY KEY, actor text NOT NULL, expected text NOT NULL, created bigint NOT NULL,
 link text UNIQUE, result text, signed_result text);

CREATE TABLE IF NOT EXISTS service_video (
 id text PRIMARY KEY, sku text NOT NULL, category text NOT NULL, series text NOT NULL,
 module_name text NOT NULL, episode text NOT NULL, position integer NOT NULL,
 transcript text NOT NULL, published integer NOT NULL DEFAULT 0,
 mime text, media bytea, updated bigint NOT NULL, editor text NOT NULL,
 revision integer NOT NULL DEFAULT 1);
