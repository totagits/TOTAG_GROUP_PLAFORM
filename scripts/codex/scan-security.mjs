import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

// Targeted static review leads, not a comprehensive secret/penetration scanner.
// Findings expose locations, never matching credential values or source excerpts.
const files = [...new Set(execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).trim().split(/\r?\n/))];
const rules = [
  ['credential-bearing-postgres-url', /postgres(?:ql)?:\/\/[^\s:@/]+:[^\s@/]+@/i, 'high'],
  ['literal-password', /\bpassword\s*[:=]\s*(['"])[^'"\n]{3,}\1/i, 'review'],
  ['literal-signing-key', /(?:JWT_SECRET|SESSION_SECRET)\s*=\s*(?:process\.env\.\w+\s*\|\|\s*)?(['"])[^'"\n]+\1/, 'high'],
  ['private-key-marker', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, 'high'],
  ['live-provider-key-pattern', /\b(?:sk_live_|rk_live_|AKIA)[A-Za-z0-9]{12,}/, 'high'],
  ['credential-console-output', /console\.(?:log|warn|error).*?(?:password|cleanPass|temporaryPassword|permanentPassword)/i, 'high'],
  ['shared-worker-comparison', /cleanPass\s*===\s*(['"])[^'"\n]+\1/, 'high'],
];
const findings = []; let inspectedTextFiles = 0;
for (const file of files) {
  if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) continue;
  const bytes = fs.readFileSync(file);
  if (bytes.includes(0) || bytes.length > 2 * 1024 * 1024) continue;
  inspectedTextFiles++;
  const seed = /server\/.*(?:seed|Seed)/.test(file);
  const test = /^(tests\/|\.github\/|\.env\.codex\.example$)/.test(file);
  bytes.toString('utf8').split(/\r?\n/).forEach((line, index) => {
    for (const [rule, pattern, severity] of rules) if (pattern.test(line)) {
      findings.push({ file, line: index + 1, rule, severity,
        classification: test ? 'synthetic/configuration fixture: verify' : seed ? 'legacy seed: disabled entrypoint must be confirmed; source cleanup still required' : 'unresolved: inspect',
      });
    }
  });
}
const result = { method: 'Targeted static review only. No match values emitted. Fixture classifications are not risk acceptance.', inspectedTextFiles, findings };
fs.mkdirSync('docs/codex/evidence', { recursive: true });
fs.writeFileSync('docs/codex/evidence/security-review.json', JSON.stringify(result, null, 2) + '\n');
const high = findings.filter(f => f.severity === 'high');
console.log(JSON.stringify({ inspectedTextFiles, findings: findings.length, highReviewLeads: high.length, status: high.length ? 'unresolved' : 'no high patterns found; not a security certification' }));
if (process.argv.includes('--enforce') && high.length) process.exitCode = 1;
