import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';

const report: { status: string; checks: string[]; reason?: string; databaseCode?: string } = { status: 'blocked', checks: [] };
let targetValidated = false;
async function verify() {
  if (process.env.CODEX_DB_TESTS !== '1' || !process.env.CODEX_TEST_DATABASE_URL) throw new Error('Synthetic database configuration required');
  const url = new URL(process.env.CODEX_TEST_DATABASE_URL);
  if (!['postgresql:', 'postgres:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    || url.username !== 'codex_test' || url.pathname !== '/totag_codex_test' || !url.password || url.search || url.hash) throw new Error('Refused database target');
  targetValidated = true;
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = url.toString();
  process.env.JWT_SECRET = randomBytes(48).toString('base64url');
  process.env.ACCESS_TOKEN_TTL_SECONDS = '900';
  const { pool } = await import('../../server/db');
  const { DatabaseStorage } = await import('../../server/storage');
  const { verifyPassword } = await import('../../server/core/passwords');
  const storage = new DatabaseStorage();
  const username = `codex_synthetic_${randomUUID().replaceAll('-', '')}`;
  const password = `SYNTHETIC-${randomBytes(16).toString('hex')}`;
  let createdId: number | undefined;
  try {
    const user = await storage.createUser({ username, password, email: `${username}@example.invalid`, firstName: 'Synthetic', lastName: 'User', role: 'employee', department: 'Codex Test', isActive: true } as any);
    createdId = user.id;
    assert.notEqual(user.password, password);
    assert.equal(await verifyPassword(password, user.password), true);
    report.checks.push('Application createUser persists a bcrypt hash, never the submitted plaintext');
    assert.equal((await storage.validateLogin(username, password))?.id, createdId);
    assert.equal(await storage.validateLogin(username, 'SYNTHETIC-WRONG'), null);
    assert.equal(await storage.validateLogin(`${username}_missing`, password), null);
    report.checks.push('Actual DatabaseStorage login accepts the correct individual credential and rejects wrong/missing identities');
    await pool.query('UPDATE users SET is_active=false WHERE id=$1', [createdId]);
    assert.equal(await storage.validateLogin(username, password), null);
    report.checks.push('Disabled corporate identity is rejected');
    // Deliberately create a synthetic legacy-invalid record to prove rejection.
    await pool.query('UPDATE users SET is_active=true, password=$1 WHERE id=$2', [password, createdId]);
    assert.equal(await storage.validateLogin(username, password), null);
    report.checks.push('Legacy plaintext corporate record is rejected');
  } finally {
    try {
      if (createdId !== undefined) await pool.query('DELETE FROM users WHERE id=$1 AND username=$2', [createdId, username]);
    } finally { await pool.end(); }
  }
  report.status = 'passed';
}
verify().catch(error => {
  report.status = targetValidated ? 'failed' : 'blocked';
  report.reason = targetValidated ? 'Corporate credential database verification failed; no credential values disclosed' : 'Missing or refused isolated synthetic database target';
  const code = error?.code ?? error?.cause?.code;
  if (typeof code === 'string' && /^[A-Z0-9]{5}$/.test(code)) report.databaseCode = code;
  process.exitCode = targetValidated ? 1 : 2;
}).finally(() => {
  fs.mkdirSync('docs/codex/evidence', { recursive: true });
  fs.writeFileSync('docs/codex/evidence/corporate-credentials-database.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
});
