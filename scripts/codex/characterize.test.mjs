import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { MobileMoneyService } from '../../server/mobileMoneyService.ts';

// Characterization of known defects, NOT acceptance tests for secure behavior.
// This reviewed module imports only node:crypto and performs no provider requests.
test('BASELINE DEFECT: arbitrary transaction is reported verified without provider confirmation', async () => {
  const result = await new MobileMoneyService().verifyPayment('SYNTHETIC-NOT-A-PROVIDER-TRANSACTION', 'mtn');
  assert.equal(result.success, true);
  assert.equal(result.verified, true);
  assert.equal(result.status, 'COMPLETED');
});

test('BASELINE DEFECT: synthetic MTN initiation returns success without a provider call', async () => {
  const result = await new MobileMoneyService().processMTNPayment('SYNTHETIC-NONROUTABLE', 1, 'SYNTHETIC-ORDER');
  assert.equal(result.success, true);
  assert.equal(result.data.status, 'SUCCESSFUL');
});

test('assessment boundary: tracked baseline application sources remain byte-for-byte unchanged', () => {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  const changes = git('diff', '4ea1b1824480943b96187ed51d05ef8edb8845bd', '--name-only', '--', 'server', 'client', 'shared', 'package.json', 'package-lock.json', 'Dockerfile', 'docker-compose.yml');
  assert.equal(changes, '');
  assert.equal(git('branch', '--show-current'), 'codex/enterprise-platform');
  assert.equal(fs.existsSync('.env'), false);
});
