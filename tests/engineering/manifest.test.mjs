import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const manifest = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
test('dependency declarations match lockfile root exactly', () => {
  for (const kind of ['dependencies', 'devDependencies', 'optionalDependencies']) assert.deepEqual(manifest[kind], lock.packages[''][kind]);
  assert.deepEqual(manifest.engines, lock.packages[''].engines);
  assert.equal(manifest.name, lock.name);
});
test('Node 24 is declared and typechecker is pinned', () => {
  assert.equal(manifest.engines.node, '24.x');
  assert.equal(manifest.devDependencies.typescript, '5.6.3');
  assert.equal(manifest.dependencies.vite, undefined);
  assert.equal(fs.readFileSync('.nvmrc', 'utf8').trim(), '24');
});
test('secrets and recovery files are ignored, sanitized template is allowed', () => {
  for (const file of ['.env', '.env.local', 'test.dump', 'test.backup', '.codex-recovery/snapshot']) {
    assert.equal(execFileSync('git', ['check-ignore', file], { encoding: 'utf8' }).trim(), file);
  }
  assert.equal(execFileSync('git', ['check-ignore', '--no-index', '--non-matching', '--verbose', '.env.codex.example'], { encoding: 'utf8' }).includes('!.env.codex.example'), true);
});
