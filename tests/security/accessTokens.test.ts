import { testPostgresUrl } from '../fixtures/pg-url.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { createCateringAuthenticator } from '../../server/core/cateringAuth';
import {
  ACCESS_ISSUER, SAAS_AUDIENCE, CATERING_AUDIENCE,
  issueSaasAccessToken, verifySaasAccessToken,
  issueCateringAccessToken, verifyCateringAccessToken,
} from '../../server/core/accessTokens';

const key = randomBytes(48).toString('base64url');
const user = { userId: 'synthetic-user', tenantId: 'synthetic-tenant-a', email: 'user@example.invalid', role: 'accountant', permissions: ['fims_gl_read'], isTenantAdmin: false };
const staff = { staffId: 17, role: 'team_lead', username: 'synthetic-staff', firstName: 'Synthetic', lastName: 'User' };
const now = Math.floor(Date.now() / 1000);
function signed(changes: Record<string, unknown> = {}, options: jwt.SignOptions = {}) {
  const payload: Record<string, unknown> = { ...user, token_use: 'saas_access', iat: now, exp: now + 300, ...changes };
  for (const name of Object.keys(payload)) if (payload[name] === undefined) delete payload[name];
  return jwt.sign(payload, key, {
    algorithm: 'HS256', issuer: ACCESS_ISSUER, audience: SAAS_AUDIENCE, subject: user.userId, ...options,
  });
}

test('SaaS identity survives a correctly scoped access-token round trip', () => {
  const token = issueSaasAccessToken(user, key);
  assert.deepEqual(verifySaasAccessToken(token, key), user);
  const payload = jwt.decode(token) as jwt.JwtPayload;
  assert.equal(payload.sub, user.userId);
  assert.equal(payload.exp! - payload.iat!, 900);
});
test('catering identity survives its own scoped round trip', () => {
  assert.deepEqual(verifyCateringAccessToken(issueCateringAccessToken(staff, key), key), staff);
});
test('SaaS and catering credentials cannot substitute for one another with the same signing key', () => {
  assert.equal(verifySaasAccessToken(issueCateringAccessToken(staff, key), key), null);
  assert.equal(verifyCateringAccessToken(issueSaasAccessToken(user, key), key), null);
});
test('wrong signing key is rejected', () => {
  assert.equal(verifySaasAccessToken(issueSaasAccessToken(user, key), randomBytes(48).toString('base64url')), null);
});
for (const [name, changes, options] of [
  ['wrong issuer', {}, { issuer: 'synthetic-other-issuer' }],
  ['wrong audience', {}, { audience: CATERING_AUDIENCE }],
  ['non-allowlisted algorithm', {}, { algorithm: 'HS384' }],
  ['wrong subject', {}, { subject: 'synthetic-other-user' }],
  ['reset-token purpose', { token_use: 'password_reset', type: 'password_reset' }, {}],
  ['email-verification purpose', { token_use: 'email_verification', type: 'email_verification' }, {}],
  ['missing purpose', { token_use: undefined }, {}],
  ['missing tenant', { tenantId: undefined }, {}],
  ['empty tenant', { tenantId: '  ' }, {}],
  ['missing permissions', { permissions: undefined }, {}],
  ['malformed permissions', { permissions: [17] }, {}],
  ['missing admin flag', { isTenantAdmin: undefined }, {}],
  ['malformed admin flag', { isTenantAdmin: 'true' }, {}],
  ['missing expiration', { exp: undefined }, {}],
  ['missing issued-at', {}, { noTimestamp: true }],
  ['expired token', { iat: now - 400, exp: now - 1 }, {}],
  ['future not-before', { nbf: now + 120 }, {}],
  ['future issued-at', { iat: now + 120, exp: now + 300 }, {}],
  ['lifetime beyond policy', { exp: now + 3601 }, {}],
  ['multiple audiences', {}, { audience: [SAAS_AUDIENCE, CATERING_AUDIENCE] }],
] as const) {
  test(`${name} is rejected at the SaaS access boundary`, () => {
    assert.equal(verifySaasAccessToken(signed(changes, options as jwt.SignOptions), key), null);
  });
}
test('unsigned but otherwise complete token is rejected', () => {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ ...user, token_use: 'saas_access', iss: ACCESS_ISSUER, aud: SAAS_AUDIENCE, sub: user.userId, iat: now, exp: now + 300 })).toString('base64url');
  assert.equal(verifySaasAccessToken(`${header}.${payload}.`, key), null);
});
test('tampering with permissions invalidates the signature', () => {
  const [header, payload, signature] = issueSaasAccessToken(user, key).split('.');
  const changed = { ...JSON.parse(Buffer.from(payload, 'base64url').toString()), isTenantAdmin: true };
  assert.equal(verifySaasAccessToken(`${header}.${Buffer.from(JSON.stringify(changed)).toString('base64url')}.${signature}`, key), null);
});
test('catering staff identifier must agree with subject', () => {
  const token = jwt.sign({ ...staff, token_use: 'catering_access', type: 'catering_staff' }, key, {
    algorithm: 'HS256', issuer: ACCESS_ISSUER, audience: CATERING_AUDIENCE, subject: '18', expiresIn: 300,
  });
  assert.equal(verifyCateringAccessToken(token, key), null);
});
test('malformed and oversized credentials fail without throwing', () => {
  for (const token of ['', 'not-a-token', 'x'.repeat(8193)]) assert.equal(verifySaasAccessToken(token, key), null);
});
test('unsafe issuance lifetime, signing key and identities fail closed', () => {
  assert.throws(() => issueSaasAccessToken(user, key, 86400));
  assert.throws(() => issueSaasAccessToken(user, 'short'));
  assert.throws(() => issueSaasAccessToken({ ...user, tenantId: '' }, key));
  assert.throws(() => issueCateringAccessToken({ ...staff, staffId: 0 }, key));
});
test('issuer never returns a credential larger than the verifier accepts', () => {
  assert.throws(() => issueSaasAccessToken({ ...user, permissions: Array.from({ length: 256 }, (_, i) => `${i}-` + 'x'.repeat(100)) }, key), /size limit/);
});

// Exercise the actual shared SaaS middleware without importing app startup or DB.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = testPostgresUrl('postgresql://127.0.0.1:55432/totag_codex_test', 'synthetic', 'synthetic');
process.env.JWT_SECRET = key;
process.env.ACCESS_TOKEN_TTL_SECONDS = '900';
const auth = await import('../../server/auth');
function middleware(header?: string) {
  const req = { headers: header ? { authorization: header } : {}, user: undefined };
  let status = 0, next = false;
  const res = { status(value: number) { status = value; return this; }, json() { return this; } };
  auth.authenticateToken(req as any, res as any, () => { next = true; });
  return { req, status, next };
}
test('shared SaaS middleware accepts only the validated server identity', () => {
  const result = middleware(`Bearer ${auth.generateToken(user)}`);
  assert.equal(result.next, true);
  assert.equal(result.req.user?.tenantId, user.tenantId);
});
test('shared middleware rejects missing, foreign-purpose and invalid tokens before next', () => {
  for (const header of [undefined, 'Bearer invalid', `Bearer ${issueCateringAccessToken(staff, key)}`]) {
    const result = middleware(header);
    assert.equal(result.next, false);
    assert.equal(result.status, 401);
  }
});
test('bearer parser rejects ambiguous credentials and accepts scheme case-insensitively', () => {
  assert.equal(auth.extractToken({ headers: { authorization: 'Bearer one,two' } } as any), null);
  assert.equal(auth.extractToken({ headers: { authorization: ['Bearer one'] } } as any), null);
  assert.equal(auth.extractToken({ headers: { authorization: 'bearer token' } } as any), 'token');
});

function cateringMiddleware(header?: string) {
  const req = { headers: header ? { authorization: header } : {}, staffUser: undefined };
  let status = 0, next = false;
  const res = { status(value: number) { status = value; return this; }, json() { return this; } };
  createCateringAuthenticator(key)(req as any, res as any, () => { next = true; });
  return { req, status, next };
}
test('actual catering middleware accepts its validated staff identity', () => {
  const result = cateringMiddleware(`Bearer ${issueCateringAccessToken(staff, key)}`);
  assert.equal(result.next, true);
  assert.equal(result.req.staffUser?.id, staff.staffId);
});
test('actual catering middleware rejects missing, invalid and SaaS credentials before next', () => {
  for (const header of [undefined, 'Bearer invalid', `Bearer ${issueSaasAccessToken(user, key)}`]) {
    const result = cateringMiddleware(header);
    assert.equal(result.next, false);
    assert.equal(result.status, 401);
  }
});
test('legacy catering tokens lacking the scoped contract are rejected', () => {
  const legacy = jwt.sign({ ...staff, type: 'catering_staff' }, key, { expiresIn: 300 });
  assert.equal(cateringMiddleware(`Bearer ${legacy}`).status, 401);
});
