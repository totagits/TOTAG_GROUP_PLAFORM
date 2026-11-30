import fs from 'node:fs';
import { spawnSync, execFileSync } from 'node:child_process';

// Capture input provenance before tests/builds update tracked evidence reports.
const sourceCommitAtRun = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const sourceWorkingTreeDirtyAtRun = Boolean(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim());

const list = (dir, extension) => fs.readdirSync(dir).filter(file => file.endsWith(extension)).map(file => `${dir}/${file}`);
const steps = [
  ['engineering', ['--test', ...list('tests/engineering', '.test.mjs')]],
  ['security-behavior', ['node_modules/tsx/dist/cli.mjs', '--test', ...list('tests/security', '.test.ts')]],
  ['frontend-build', ['node_modules/vite/bin/vite.js', 'build']],
  ['backend-build', ['scripts/codex/build-backend.mjs']],
  ['typecheck', ['node_modules/typescript/bin/tsc', '--pretty', 'false', '--incremental', 'false']],
  ['security-static-enforcement', ['scripts/codex/scan-security.mjs', '--enforce']],
  ['database-migration-and-recovery', ['scripts/codex/verify-database.mjs']],
];
fs.mkdirSync('.codex-recovery/verification', { recursive: true });
const results = [];
for (const [name, args] of steps) {
  const run = spawnSync(process.execPath, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 20 * 1024 * 1024 });
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;
  fs.writeFileSync(`.codex-recovery/verification/${name}.log`, output);
  const status = name === 'database-migration-and-recovery' && run.status === 2 ? 'blocked' : run.status === 0 ? 'passed' : 'failed';
  const result = { name, status, exitCode: run.status, spawnError: run.error ? 'Process execution failed; inspect local logs' : null };
  if (name === 'typecheck') result.diagnostics = (output.match(/error TS\d+:/g) || []).length;
  if (name === 'engineering' || name === 'security-behavior') {
    result.tests = Object.fromEntries(['tests', 'pass', 'fail', 'skipped'].flatMap(key => {
      const match = output.match(new RegExp(`^(?:ℹ|#)\\s+${key}\\s+(\\d+)`, 'm'));
      return match ? [[key, Number(match[1])]] : [];
    }));
  }
  results.push(result);
  console.log(`${name}: ${status}${result.diagnostics === undefined ? '' : ` (${result.diagnostics} diagnostics)`}`);
}
const report = {
  sourceCommitAtRun,
  sourceWorkingTreeDirtyAtRun,
  workingTreeDirtyAfterChecks: Boolean(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()),
  node: process.version, results,
  totals: Object.fromEntries(['passed', 'failed', 'blocked', 'skipped', 'not-executed'].map(status => [status, results.filter(result => result.status === status).length])),
};
fs.mkdirSync('docs/codex/evidence', { recursive: true });
fs.writeFileSync('docs/codex/evidence/verification-run.json', JSON.stringify(report, null, 2) + '\n');
if (results.some(result => result.status !== 'passed')) process.exitCode = 1;
