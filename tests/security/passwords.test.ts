import { randomBytes } from "node:crypto";
import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import { hashPassword, verifyPassword } from '../../server/core/passwords';

const password = randomBytes(24).toString("base64url");
const hash = await hashPassword(password);
test('new credentials use salted bcrypt at cost twelve', async () => {
  assert.notEqual(hash, password);
  assert.equal(bcrypt.getRounds(hash), 12);
  assert.equal(await verifyPassword(password, hash), true);
  assert.notEqual(await hashPassword(password), hash);
});
test('wrong passwords do not authenticate', async () => {
  assert.equal(await verifyPassword('SYNTHETIC-WRONG', hash), false);
});
test('legacy plaintext records never become valid authentication', async () => {
  assert.equal(await verifyPassword(password, password), false);
});
test('malformed hashes and non-string input fail without throwing', async () => {
  for (const candidate of [null, undefined, {}, [], 17, 'not-a-hash']) assert.equal(await verifyPassword(password, candidate), false);
  for (const candidate of [null, undefined, {}, [], 17]) assert.equal(await verifyPassword(candidate, hash), false);
});
test('bcrypt truncation cannot authenticate a different overlong password', async () => {
  const prefix = 'x'.repeat(72);
  const stored = await hashPassword(prefix);
  assert.equal(await verifyPassword(prefix, stored), true);
  assert.equal(await verifyPassword(prefix + 'different-suffix', stored), false);
});
test('invalid and overlong inputs are rejected before hashing', async () => {
  for (const input of ['', 'x'.repeat(73), null, undefined, 17]) await assert.rejects(hashPassword(input));
});
test('password limits count UTF-8 bytes rather than JavaScript characters', async () => {
  const allowed = '😀'.repeat(18);
  assert.equal(Buffer.byteLength(allowed), 72);
  const stored = await hashPassword(allowed);
  assert.equal(await verifyPassword(allowed, stored), true);
  assert.equal(await verifyPassword(allowed + '😀', stored), false);
  await assert.rejects(hashPassword('é'.repeat(37)));
});
test('weak and excessive bcrypt work factors require controlled credential reset', async () => {
  const weak = await bcrypt.hash(password, 4);
  assert.equal(await verifyPassword(password, weak), false);
  assert.equal(await verifyPassword(password, hash.replace('$12$', '$16$')), false);
});
