import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

// Static inventory only: never import application modules or connect to services.
const root = process.cwd();
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const baseline = '4ea1b1824480943b96187ed51d05ef8edb8845bd';
const files = git('ls-tree', '-r', '--name-only', '4ea1b1824480943b96187ed51d05ef8edb8845bd').split(/\r?\n/);
const cache = new Map();
const bytes = f => {
  if (!cache.has(f)) cache.set(f, execFileSync('git', ['show', `${baseline}:${f}`], { cwd: root, maxBuffer: 64 * 1024 * 1024 }));
  return cache.get(f);
};
const read = f => bytes(f).toString('utf8');
const sources = files.filter(f => /\.(tsx?|jsx?|mjs|sql|ya?ml)$/.test(f));
const routes = [], tables = [], indicators = [];
const patterns = [
  ['credential-fallback', /(?:JWT_SECRET|SESSION_SECRET|databaseUrl)\s*=.*\|\|/],
  ['credential-comparison-review', /(?:password|pin)\s*===|===\s*(?:password|pin)/i],
  ['runtime-ddl', /CREATE TABLE|ALTER TABLE/i],
  ['memory-storage', /new Map[<(]|new Mem\w*Storage/],
  ['browser-auth-storage', /localStorage\.(?:setItem|getItem).*?(?:token|auth|user)/i],
  ['console-audit', /console\.(?:log|warn).*?\[AUDIT\]/],
  ['payment-simulation-review', /simulat|mock.*payment|payment.*mock/i],
  ['recovery-route-review', /(?:app|router)\.(?:post|put|patch).*?(?:reset|password)/i],
  ['seed-execution-review', /await seed\w+\(/],
];
for (const file of sources) {
  const source = read(file);
  const lines = source.split(/\r?\n/);
  lines.forEach((line, i) => {
    // Emit locations and categories, never credential values or matching source lines.
    for (const [category, pattern] of patterns) if (pattern.test(line)) indicators.push({ category, file, line: i + 1 });
    const route = line.match(/\b(app|router)\.(get|post|put|patch|delete|options|head)\s*\(\s*['"`]([^'"`]+)['"`]/);
    if (route) routes.push({ file, line: i + 1, method: route[2].toUpperCase(), path: route[3], middlewareReview: 'unreviewed; inspect handler and mounting chain' });
    const table = line.match(/export const (\w+)\s*=\s*pgTable\(\s*['"]([^'"]+)/);
    if (table) tables.push({ symbol: table[1], table: table[2], file, line: i + 1 });
  });
}
const manifest = JSON.parse(read('package.json'));
const lock = JSON.parse(read('package-lock.json'));
const migrationTables = [...new Set(files.filter(f => /^migrations\/.*\.sql$/.test(f)).flatMap(f => [...read(f).matchAll(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?"([^\"]+)"/gi)].map(m => m[1])))];
const dependencyDrift = [];
for (const kind of ['dependencies', 'devDependencies', 'optionalDependencies']) {
  const left = manifest[kind] || {}, right = lock.packages?.['']?.[kind] || {};
  for (const name of new Set([...Object.keys(left), ...Object.keys(right)])) {
    if (left[name] !== right[name]) dependencyDrift.push({ kind, name, manifest: left[name] ?? null, lock: right[name] ?? null });
  }
}
const result = {
  project: 'TOTAG Enterprise Platform — Codex Edition',
  baseline: '4ea1b1824480943b96187ed51d05ef8edb8845bd',
  head: git('rev-parse', 'HEAD'), branch: git('branch', '--show-current'),
  method: 'Static extraction from immutable baseline Git blobs, not current working files, executed API coverage or a comprehensive secret scan. Multi-line/dynamic routes may be missed; middleware is not inferred.',
  trackedFiles: files.length,
  sourceFiles: sources.length,
  sourceLines: sources.reduce((n, f) => n + read(f).split(/\r?\n/).length, 0),
  routes, tables, indicators, dependencyDrift,
  dependencies: Object.entries(lock.packages || {}).filter(([p]) => p.startsWith('node_modules/')).map(([p, v]) => ({ path: p, version: v.version, dev: Boolean(v.dev), license: v.license ?? null })),
  frontendPages: files.filter(f => /^client\/src\/pages\/.*\.tsx$/.test(f)),
  migrations: files.filter(f => /^migrations\/.*\.sql$/.test(f)),
  migrationTables,
  declaredTablesWithoutCreateInMigration: tables.filter(t => !migrationTables.includes(t.table)).map(t => t.table),
  frontendRouteDeclarations: [...read('client/src/App.tsx').matchAll(/<Route\s+path=["']([^"']+)["']/g)].map(m => m[1]),
  workflows: files.filter(f => /^\.github\/workflows\//.test(f)),
  baselineSourceHashes: files.filter(f => /^(server|client|shared)\//.test(f) || ['package.json', 'package-lock.json', 'Dockerfile', 'docker-compose.yml'].includes(f)).map(file => ({ file, sha256: crypto.createHash('sha256').update(bytes(file)).digest('hex') })),
};
fs.mkdirSync('docs/codex/evidence', { recursive: true });
fs.writeFileSync('docs/codex/evidence/baseline-git-inventory.json', JSON.stringify(result, null, 2) + '\n');
fs.writeFileSync('docs/codex/evidence/baseline-git-routes.csv', 'file,line,method,path,review\n' + routes.map(r => [r.file, r.line, r.method, r.path, 'unreviewed'].map(x => '"' + String(x).replaceAll('"','""') + '"').join(',')).join('\n') + '\n');
console.log(JSON.stringify({ trackedFiles: result.trackedFiles, sourceFiles: result.sourceFiles, sourceLines: result.sourceLines, routes: routes.length, tables: tables.length, pages: result.frontendPages.length, migrations: result.migrations, workflows: result.workflows, dependencies: result.dependencies.length, dependencyDrift, indicatorCounts: Object.fromEntries(patterns.map(([k]) => [k, indicators.filter(x => x.category === k).length])) }, null, 2));
