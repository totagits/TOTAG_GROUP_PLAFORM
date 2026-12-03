import { testPostgresUrl } from '../fixtures/pg-url.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

for (const [name, url] of Object.entries({
  remote: testPostgresUrl('postgresql://production.invalid/totag_codex_test', 'codex_test', 'SYNTHETIC-CANARY'),
  database: testPostgresUrl('postgresql://127.0.0.1/production', 'codex_test', 'SYNTHETIC-CANARY'),
  user: testPostgresUrl('postgresql://127.0.0.1/totag_codex_test', 'production', 'SYNTHETIC-CANARY'),
  parameterOverride: testPostgresUrl('postgresql://127.0.0.1/totag_codex_test?host=production.invalid', 'codex_test', 'SYNTHETIC-CANARY'),
})) {
  test(`database harness refuses ${name} before connecting`, () => {
    const result = spawnSync(process.execPath, ['scripts/codex/verify-database.mjs', '--policy-report'], {
      encoding: 'utf8', windowsHide: true,
      env: { ...process.env, CODEX_DB_TESTS: '1', CODEX_TEST_DATABASE_URL: url },
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Refused database target/);
    assert.ok(!`${result.stdout}${result.stderr}`.includes('SYNTHETIC-CANARY'));
  });
}
