-- Run ONLY as owner inside the new totag-codex-db resource, using psql.
-- Passwords are prompted; never include them in shell history or logs.
\set ON_ERROR_STOP on
SELECT current_database()='totag_codex_staging' AS correct_database \gset
\if :correct_database
\else
 \echo 'Refusing bootstrap outside totag_codex_staging'
 \quit 1
\endif
CREATE ROLE codex_staging_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE codex_staging_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
\password codex_staging_migrator
\password codex_staging_app
REVOKE ALL ON DATABASE totag_codex_staging FROM PUBLIC;
GRANT CONNECT ON DATABASE totag_codex_staging TO codex_staging_migrator,codex_staging_app;
GRANT CREATE ON DATABASE totag_codex_staging TO codex_staging_migrator;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE,CREATE ON SCHEMA public TO codex_staging_migrator;
