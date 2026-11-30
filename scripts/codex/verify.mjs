import fs from 'node:fs';
import { spawnSync, execFileSync } from 'node:child_process';

const list = (dir, extension) => fs.readdirSync(dir).filter(file => file.endsWith(extension)).map(file => `${dir}/${file}`);
const steps = [
  ['engineering', ['--test', ...list('tests/engineering', '.test.mjs')]],
  ['security-behavior', ['node_modules/tsx/dist/cli.mjs', '--test', ...list('tests/security', '.test.ts')]],
  ['frontend-build', ['node_modules/vite/bin/vite.js', 'build']],
  ['backend-build', ['node_modules/esbuild/bin/esbuild', 'server/index.ts', '--platform=node', '--packages=external', '--bundle', '--format=esm', '--outdir=dist']],
  ['typecheck', ['node_modules/typescript/bin/tsc', '--pretty', 'false', '--incremental', 'false']],
  ['security-static-enforcement', ['scripts/codex/scan-security.mjs', '--enforce']],
  ['database-migration-and-recovery', ['scripts/codex/verify-database.mjs']],
];
// esbuild's bin entry is a JS launcher in the installed npm package.
fs.mkdirSync('.codex-recovery/verification', { recursive: true });
const results = [];
for (const [name, args] of steps) {
  const run = spawnSync(process.execPath, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 20 * 1024 * 1024 });
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;
  fs.writeFileSync(`.codex-recovery/verification/${name}.log`, output);
  const status = name === 'database-migration-and-recovery' && run.status === 2 ? 'blocked' : run.status === 0 ? 'passed' : 'failed';
  const result = { name, status, exitCode: run.status, spawnError: run.error ? 'Process execution failed; inspect local logs' : null };
  if (name === 'typecheck') result.diagnostics = (output.match(/error TS\d+:/g) || []).length;
  results.push(result);
  console.log(`${name}: ${status}${result.diagnostics === undefined ? '' : ` (${result.diagnostics} diagnostics)`}`);
}
const report = {
  sourceCommitAtRun: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  sourceWorkingTreeDirtyAtRun: Boolean(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()),
  node: process.version, results,
  totals: Object.fromEntries(['passed', 'failed', 'blocked', 'skipped', 'not-executed'].map(status => [status, results.filter(result => result.status === status).length])),
};
fs.mkdirSync('docs/codex/evidence', { recursive: true });
fs.writeFileSync('docs/codex/evidence/verification-run.json', JSON.stringify(report, null, 2) + '\n');
if (results.some(result => result.status !== 'passed')) process.exitCode = 1;
