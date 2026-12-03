import { randomBytes } from "node:crypto";
import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import { authenticateStaff } from '../../server/core/staffAuthentication';
import { loginCatering } from '../../client/src/lib/cateringLogin';

const password = randomBytes(24).toString("base64url");
const staff = { id: 17, password: await bcrypt.hash(password, 12), isActive: true };
test('registered active catering staff can authenticate with individually hashed password', async () => {
  assert.equal(await authenticateStaff({ username: 'synthetic-staff', password }, async () => staff), staff);
});
test('unknown identities do not receive fallback access', async () => {
  assert.equal(await authenticateStaff({ username: 'synthetic-missing', password }, async () => undefined), null);
});
test('wrong passwords and disabled users fail', async () => {
  assert.equal(await authenticateStaff({ username: 'synthetic-staff', password: randomBytes(24).toString("base64url") }, async () => staff), null);
  assert.equal(await authenticateStaff({ username: 'synthetic-staff', password }, async () => ({ ...staff, isActive: false })), null);
});
test('plaintext credential records are rejected', async () => {
  assert.equal(await authenticateStaff({ username: 'synthetic-staff', password }, async () => ({ ...staff, password })), null);
});
test('invalid credentials are rejected before lookup', async () => {
  let lookups = 0;
  for (const input of [null, {}, { username: [], password }, { username: 'synthetic', password: randomBytes(24).toString("base64url").repeat(73) }]) {
    assert.equal(await authenticateStaff(input, async () => { lookups++; return staff; }), null);
  }
  assert.equal(lookups, 0);
});
test('database failures propagate; they never become successful authentication', async () => {
  await assert.rejects(authenticateStaff({ username: 'synthetic', password }, async () => { throw new Error('SYNTHETIC-DB-FAILURE'); }));
});

const identity = { id: 17, username: 'synthetic', firstName: 'Synthetic', lastName: 'User', role: 'team_lead' };
const mock = (response: Response): typeof fetch => async () => response;
test('browser login uses only the same-origin API and valid server identity', async () => {
  const request: typeof fetch = async (url, options) => {
    assert.equal(url, '/api/catering/auth/login');
    assert.equal(options?.credentials, 'same-origin');
    return Response.json({ success: true, token: 'synthetic-test-response', user: { ...identity, password: randomBytes(24).toString("base64url") } });
  };
  const result = await loginCatering('synthetic', password, request);
  assert.equal(result.user.id, 17);
  assert.ok(!('password' in result.user));
});
for (const [name, response] of Object.entries({
  unauthorized: Response.json({ success: false }, { status: 401 }),
  unavailable: new Response('<html>Unavailable</html>', { status: 503 }),
  staticHTML: new Response('<html>Static website</html>', { headers: { 'content-type': 'text/html' } }),
  malformedIdentity: Response.json({ success: true, token: 'synthetic', user: {} }),
})) {
  test(`browser ${name} response never becomes authenticated`, async () => {
    await assert.rejects(loginCatering('synthetic', password, mock(response)));
  });
}
test('offline browser login fails instead of generating local credentials', async () => {
  const request: typeof fetch = async () => { throw new TypeError('SYNTHETIC-OFFLINE'); };
  await assert.rejects(loginCatering('synthetic', password, request));
});
