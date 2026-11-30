import fs from 'node:fs';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import pg from 'pg';

// This harness never imports application startup, seeds or runtime-DDL modules.
// It requires an EMPTY, expressly named synthetic database on loopback.
const evidence = { status: 'blocked', checks: [], applicationTenantIsolationVerified: false };
const save = () => {
  const policyTest = process.argv.includes('--policy-report');
  fs.mkdirSync(policyTest ? '.codex-recovery' : 'docs/codex/evidence', { recursive: true });
  fs.writeFileSync(policyTest ? '.codex-recovery/database-policy-report.json' : 'docs/codex/evidence/database-verification.json', JSON.stringify(evidence, null, 2) + '\n');
};
const raw = process.env.CODEX_TEST_DATABASE_URL;
if (process.env.CODEX_DB_TESTS !== '1' || !raw) {
  evidence.reason = 'Set CODEX_DB_TESTS=1 and an isolated CODEX_TEST_DATABASE_URL; no database contacted.';
  save(); console.error(evidence.reason); process.exit(2);
}
let url;
try {
  url = new URL(raw);
  if (!['postgresql:', 'postgres:'].includes(url.protocol)
    || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    || url.pathname !== '/totag_codex_test'
    || url.username !== 'codex_test'
    || url.search || url.hash
    || !url.password) throw new Error();
} catch {
  evidence.reason = 'Refused database target: requires loopback, codex_test user and totag_codex_test database.';
  save(); console.error(evidence.reason); process.exit(2);
}
const source = new pg.Client({ connectionString: raw, connectionTimeoutMillis: 5000 });
const restoreName = `totag_codex_test_restore_${crypto.randomBytes(6).toString('hex')}`;
let createdRestore = false, connected = false, restore;
const commandEnv = { ...process.env, PGPASSWORD: decodeURIComponent(url.password) };
const cliArgs = ['--host', url.hostname, '--port', url.port || '5432', '--username', decodeURIComponent(url.username)];
const run = (name, args) => {
  const result = spawnSync(name, args, { env: commandEnv, encoding: 'utf8', windowsHide: true });
  if (result.error || result.status !== 0) throw new Error(`${name} unavailable or failed; sensitive provider output withheld`);
};
try {
  // Validate tools before making any schema changes.
  run('pg_dump', ['--version']); run('pg_restore', ['--version']);
  await source.connect(); connected = true;
  const initial = await source.query("SELECT count(*)::int AS total FROM pg_tables WHERE schemaname='public'");
  if (initial.rows[0].total !== 0) throw new Error('Refused non-empty synthetic database; no cleanup of existing records is authorized');
  const migration = fs.readFileSync('migrations/0000_add-subscriptions-external-id.sql', 'utf8');
  await source.query('BEGIN');
  try {
    await source.query(migration);
    await source.query('COMMIT');
  } catch (error) { await source.query('ROLLBACK'); throw error; }
  const migrated = await source.query("SELECT count(*)::int AS total FROM pg_tables WHERE schemaname='public'");
  evidence.checks.push({ check: 'baseline migration on empty PostgreSQL', status: 'passed', tables: migrated.rows[0].total, sha256: crypto.createHash('sha256').update(migration).digest('hex') });
  await source.query('CREATE TABLE _codex_recovery_probe (id integer PRIMARY KEY, tenant_id text NOT NULL, amount numeric(15,2) NOT NULL)');
  await source.query("INSERT INTO _codex_recovery_probe VALUES (1, 'synthetic-tenant-a', 0.1::numeric + 0.2::numeric)");
  const exact = await source.query('SELECT amount::text FROM _codex_recovery_probe WHERE id=1');
  if (exact.rows[0].amount !== '0.30') throw new Error('Exact numeric probe failed');
  await source.query('BEGIN');
  await source.query("INSERT INTO _codex_recovery_probe VALUES (2, 'synthetic-tenant-b', 1.00)");
  await source.query('ROLLBACK');
  const count = await source.query('SELECT count(*)::int AS total FROM _codex_recovery_probe');
  if (count.rows[0].total !== 1) throw new Error('Rollback probe failed');
  evidence.checks.push({ check: 'PostgreSQL exact numeric and transaction rollback probes (not application accounting)', status: 'passed' });
  run(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/codex/verify-auth-database.ts']);
  evidence.checks.push({ check: 'Actual corporate credential persistence, hashed login, disabled account and legacy plaintext rejection', status: 'passed' });
  fs.mkdirSync('.codex-recovery', { recursive: true });
  const archive = `.codex-recovery/${restoreName}.dump`;
  run('pg_dump', [...cliArgs, '--dbname', 'totag_codex_test', '--format=custom', '--file', archive]);
  // Name is locally generated, never supplied by a caller.
  await source.query(`CREATE DATABASE "${restoreName}"`); createdRestore = true;
  run('pg_restore', [...cliArgs, '--dbname', restoreName, '--no-owner', '--exit-on-error', archive]);
  const restoreUrl = new URL(raw); restoreUrl.pathname = `/${restoreName}`;
  restore = new pg.Client({ connectionString: restoreUrl.toString(), connectionTimeoutMillis: 5000 });
  await restore.connect();
  const restored = await restore.query('SELECT id, tenant_id, amount::text FROM _codex_recovery_probe ORDER BY id');
  if (JSON.stringify(restored.rows) !== JSON.stringify([{ id: 1, tenant_id: 'synthetic-tenant-a', amount: '0.30' }])) throw new Error('Restored synthetic data did not match');
  const restoredTables = await restore.query("SELECT count(*)::int AS total FROM pg_tables WHERE schemaname='public'");
  if (restoredTables.rows[0].total !== migrated.rows[0].total + 1) throw new Error('Restored schema count did not match');
  evidence.checks.push({ check: 'pg_dump/pg_restore into separate generated database', status: 'passed', archiveSha256: crypto.createHash('sha256').update(fs.readFileSync(archive)).digest('hex') });
  evidence.status = 'passed';
} catch (error) {
  evidence.status = connected ? 'failed' : 'blocked';
  // Database/provider errors can contain credential-bearing connection details.
  evidence.reason = error instanceof Error && /Refused|probe failed|did not match|unavailable or failed/.test(error.message)
    ? error.message : 'Database verification could not complete; inspect isolated environment without publishing connection details.';
  process.exitCode = evidence.status === 'blocked' ? 2 : 1;
} finally {
  if (restore) await restore.end().catch(() => {});
  if (createdRestore && connected) await source.query(`DROP DATABASE "${restoreName}"`).catch(() => { evidence.status = 'failed'; evidence.restoreCleanup = 'failed'; process.exitCode = 1; });
  if (connected) await source.end();
  save();
  console.log(JSON.stringify(evidence));
}
