import { testPostgresUrl } from '../fixtures/pg-url.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { loadRuntimeConfig } from '../../server/core/config';
import { rejectLegacySeed } from '../../server/core/seedPolicy';

const valid = () => ({ NODE_ENV: 'test', DATABASE_URL: testPostgresUrl('postgresql://127.0.0.1:55432/totag_codex_test', 'synthetic', 'synthetic'), JWT_SECRET: randomBytes(48).toString('base64url') });
for (const field of ['NODE_ENV', 'DATABASE_URL', 'JWT_SECRET']) {
  test(`missing ${field} fails closed`, () => {
    const env: Record<string, string | undefined> = valid();
    delete env[field];
    assert.throws(() => loadRuntimeConfig(env), new RegExp(field));
  });
}
for (const [name, change] of Object.entries({
  'non PostgreSQL URL': { DATABASE_URL: 'https://example.invalid/database' },
  'malformed database URL': { DATABASE_URL: 'SYNTHETIC-INVALID-URL' },
  'missing database name': { DATABASE_URL: 'postgresql://127.0.0.1/' },
  'short signing key': { JWT_SECRET: 'short' },
  'placeholder key': { JWT_SECRET: 'REPLACE-ME-WITH-A-RANDOM-SECRET-OF-AT-LEAST-32-CHARACTERS' },
  'invalid environment': { NODE_ENV: 'staging' },
  'invalid port': { PORT: '65536' },
  'invalid host': { HOST: 'example.invalid' },
  'token lifetime too short': { ACCESS_TOKEN_TTL_SECONDS: '59' },
  'token lifetime too long': { ACCESS_TOKEN_TTL_SECONDS: '3601' },
})) {
  test(`${name} is rejected`, () => assert.throws(() => loadRuntimeConfig({ ...valid(), ...change })));
}
test('valid configuration is immutable and defaults to loopback', () => {
  const config = loadRuntimeConfig(valid());
  assert.equal(config.HOST, '127.0.0.1');
  assert.equal(config.PORT, 5000);
  assert.equal(config.ACCESS_TOKEN_TTL_SECONDS, 900);
  assert.ok(Object.isFrozen(config));
});
test('configuration failure never includes credentials', () => {
  const sentinel = 'SYNTHETIC-SECRET-CANARY';
  assert.throws(() => loadRuntimeConfig({ ...valid(), JWT_SECRET: sentinel }), error => {
    assert.ok(error instanceof Error);
    assert.ok(!error.message.includes(sentinel));
    return true;
  });
});
test('historical demonstration seeds are always disabled', () => assert.throws(rejectLegacySeed, /disabled/));
