import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

for (const [name, url] of Object.entries({
  remote: 'postgresql://codex_test:SYNTHETIC-CANARY@production.invalid/totag_codex_test',
  database: 'postgresql://codex_test:SYNTHETIC-CANARY@127.0.0.1/production',
  user: 'postgresql://production:SYNTHETIC-CANARY@127.0.0.1/totag_codex_test',
  parameterOverride: 'postgresql://codex_test:SYNTHETIC-CANARY@127.0.0.1/totag_codex_test?host=production.invalid',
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
