import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { stripTypeScriptTypes } from 'node:module';

// Keep characterization tied to the immutable original, even during remediation.
const baselineSource = execFileSync('git', ['show', '4ea1b1824480943b96187ed51d05ef8edb8845bd:server/mobileMoneyService.ts'], { encoding: 'utf8' });
const moduleSource = stripTypeScriptTypes(baselineSource);
const { MobileMoneyService } = await import(`data:text/javascript;base64,${Buffer.from(moduleSource).toString('base64')}`);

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

test('independent development preserves the original assessment checkpoint', () => {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  git('merge-base', '--is-ancestor', 'ee67867744b608577d3b7fd7e678447857f0610b', 'HEAD');
  assert.equal(git('branch', '--show-current'), 'codex/enterprise-platform');
  assert.equal(fs.existsSync('.env'), false);
});
