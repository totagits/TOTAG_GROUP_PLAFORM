"""Controlled migration through the staging DB's existing local administrator channel.

Runs psql through docker exec, then SET LOCAL ROLE to the restricted migrator. No
owner DSN is copied into the app, no password is read/reset, and no port is opened.
Audit by default. --apply requires the exact reviewed source commit.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import uuid

DATABASE = 'siseonjcvhosevcj6zn89gze'
ROOT = Path(__file__).resolve().parents[2]


def checked(command, **options):
    p = subprocess.run(command, capture_output=True, text=True, timeout=120, **options)
    if p.returncode:
        raise RuntimeError('Staging migration command failed')
    return p.stdout


def plan():
    files = sorted((ROOT / 'staging/migrations').glob('*.sql'))
    if not files or any(not re.fullmatch(r'\d{4}_[a-z_]+\.sql', f.name) for f in files):
        raise RuntimeError('Invalid migration files')
    return [(f.name, f.read_bytes().replace(b'\r\n', b'\n')) for f in files]


def sql_for(migrations):
    checks = []
    for name, data in migrations:
        checksum = hashlib.sha256(data).hexdigest()
        checks.append(f"('{name}','{checksum}')")
    expected = ','.join(checks)
    sql = ["BEGIN; SET LOCAL ROLE codex_staging_migrator; SET LOCAL statement_timeout='60s'; SET LOCAL lock_timeout='15s';",
           """DO $guard$ BEGIN
 IF current_database()<>'totag_codex_staging' OR current_user<>'codex_staging_migrator'
 OR current_setting('server_version_num')::int NOT BETWEEN 160000 AND 169999
 OR EXISTS(SELECT FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls))
 THEN RAISE EXCEPTION 'Staging database identity refused'; END IF;
 IF NOT pg_try_advisory_xact_lock(746182341) THEN RAISE EXCEPTION 'Concurrent migration refused'; END IF;
 IF to_regclass('codex_staging.schema_migrations') IS NULL THEN
  IF EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname<>'information_schema' AND c.relkind IN ('r','p','v','m','S','f')) THEN RAISE EXCEPTION 'Nonempty unjournaled database refused'; END IF;
  CREATE SCHEMA codex_staging;
  CREATE TABLE codex_staging.schema_migrations(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now());
 END IF;
 END $guard$;""",
           f"""DO $guard$ BEGIN
 IF EXISTS(WITH expected_migrations(name,checksum) AS (VALUES {expected}) SELECT FROM codex_staging.schema_migrations j LEFT JOIN expected_migrations e USING(name) WHERE e.name IS NULL OR e.checksum<>j.checksum)
 OR EXISTS(WITH expected_migrations(name,checksum) AS (VALUES {expected}) SELECT FROM expected_migrations e JOIN codex_staging.schema_migrations j ON e.name<j.name LEFT JOIN codex_staging.schema_migrations before_j ON before_j.name=e.name WHERE before_j.name IS NULL)
 THEN RAISE EXCEPTION 'Migration history or checksum mismatch'; END IF;
 END $guard$;"""]
    for name, data in migrations:
        checksum = hashlib.sha256(data).hexdigest()
        # psql conditionals keep already-applied SQL from being executed again.
        sql += [f"SELECT NOT EXISTS(SELECT FROM codex_staging.schema_migrations WHERE name='{name}') AS pending \\gset",
                '\\if :pending', data.decode('utf8'),
                f"INSERT INTO codex_staging.schema_migrations(name,checksum) VALUES('{name}','{checksum}');", '\\endif']
    sql += ["""GRANT USAGE ON SCHEMA public,codex_staging TO codex_staging_app;
 GRANT SELECT ON ALL TABLES IN SCHEMA public TO codex_staging_app;
 GRANT SELECT,INSERT,UPDATE,DELETE ON codex_staging.accounts,codex_staging.sessions,codex_staging.review_tasks TO codex_staging_app;
 GRANT SELECT,INSERT ON codex_staging.audit_events TO codex_staging_app;
 GRANT SELECT ON codex_staging.schema_migrations TO codex_staging_app;
 GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA codex_staging TO codex_staging_app;
 DO $guard$ BEGIN
 IF (SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE')<>83 THEN RAISE EXCEPTION 'Incomplete schema'; END IF;
 END $guard$;
 COMMIT;
 SELECT json_build_object('event','staging_migration_complete','tables',83,'migrations',(SELECT count(*) FROM codex_staging.schema_migrations));"""]
    return '\n'.join(sql) + '\n'


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--apply', action='store_true')
    p.add_argument('--expected-commit', required=True)
    p.add_argument('--ci', action='store_true')
    args = p.parse_args()
    head = checked(['git', '-C', str(ROOT), 'rev-parse', 'HEAD']).strip()
    if not re.fullmatch('[a-f0-9]{40}', args.expected_commit) or head != args.expected_commit:
        raise RuntimeError('Reviewed source commit mismatch')
    database = DATABASE
    if args.ci:
        if os.environ.get('GITHUB_ACTIONS') != 'true':
            raise RuntimeError('Disposable CI runner required')
        database = 'codex-migration-rehearsal'
    resource = json.loads(checked(['docker', 'inspect', database]))[0]
    env = dict(v.split('=', 1) for v in resource['Config']['Env'] if '=' in v)
    if env.get('POSTGRES_DB') != 'totag_codex_staging' or not re.match(r'postgres:16(?:[.-]|$)', resource['Config']['Image']):
        raise RuntimeError('Staging database resource mismatch')
    migrations = plan()
    if not args.apply:
        print(json.dumps({'event': 'staging_migration_review', 'commit': head, 'files': [n for n, _ in migrations]}))
        return
    backup_directory = (Path(os.environ['RUNNER_TEMP']) / 'codex-staging-backups') if args.ci else Path('/opt/totag-codex-staging/backups')
    if backup_directory.is_symlink():
        raise RuntimeError('Symlink backup directory refused')
    backup_directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    if not args.ci and (backup_directory.stat().st_uid != 0 or backup_directory.stat().st_mode & 0o077):
        raise RuntimeError('Private administrator-owned backup directory required')
    backup = backup_directory / f'{time.time_ns()}-{uuid.uuid4().hex}.dump'
    fd = os.open(backup, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, 'wb') as stream:
        saved = subprocess.run(['docker', 'exec', database, 'sh', '-c',
                                'exec pg_dump -U "$POSTGRES_USER" -d totag_codex_staging --format=custom'],
                               stdout=stream, stderr=subprocess.PIPE, timeout=120)
        if saved.returncode:
            raise RuntimeError('Private staging backup failed; migration not started')
    output = checked(['docker', 'exec', '-i', database, 'sh', '-c',
                      'exec psql -X -q -t -A -U "$POSTGRES_USER" -d totag_codex_staging -v ON_ERROR_STOP=1'], input=sql_for(migrations))
    result = json.loads([line for line in output.splitlines() if line.startswith('{')][-1])
    result['commit'] = head
    result['backup'] = str(backup)
    print(json.dumps(result))


if __name__ == '__main__':
    try:
        main()
    except Exception:
        print(json.dumps({'event': 'staging_migration_failed', 'details': 'Controlled operation failed; inspect the staging migration journal before retrying; no automatic restore performed'}), file=sys.stderr)
        sys.exit(1)
