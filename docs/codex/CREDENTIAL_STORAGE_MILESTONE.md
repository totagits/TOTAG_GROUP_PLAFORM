# Corporate credential storage and verification

Date: 2026-11-30. Approved WP-03 engineering slice; independent branch only.

## Implementation

The generic corporate DatabaseStorage login now verifies a bcrypt hash instead of comparing password strings. createUser accepts a raw password and hashes it before insertion. Historical account seed paths remain disabled. Callers must follow this raw-input contract; pre-hashed input is not the createUser contract.

SaaS password helpers and catering credential verification share the same small password module. New hashes use cost 12 and independent salts. Verification supports bcrypt 2a/2b at work factors 10–15, rejecting plaintext, malformed/unsupported hashes and unsafe work factors. Empty/non-string inputs fail closed. UTF-8 byte limits prevent bcrypt's 72-byte truncation from accepting a different overlong credential.

This is not a live-account migration. No production or Harness password was read, replaced, rehashed or reset. Existing plaintext/unsupported records cannot authenticate under the Codex code. Before an operational migration, identify affected account IDs without exporting credentials, obtain an approved secure reset/provisioning process, notify users through an approved provider, verify reset ownership and revoke prior sessions. Never silently add a plaintext login fallback or generate shared default passwords.

Complete password policy, compromised-password screening, account lockout/rate limits, recovery lifecycle, current membership checks, sessions and worker identities remain open. These changes do not represent full WP-03 or enterprise-authentication acceptance.

## Verification

Local security suite: 75 passed, zero failed/skipped. Engineering suite: seven passed, zero failed/skipped. Backend build passed. TypeScript remains at 283 diagnostics; no new core authentication-module diagnostics.

Added hosted PostgreSQL integration using the actual DatabaseStorage createUser and validateLogin methods. It creates only a generated synthetic account, checks hashed persistence, correct/wrong/missing identity behavior, disabled-account denial and deliberate legacy-plaintext rejection, then removes only its generated row. It imports no app startup, catering router, provider initialization or legacy seeds. The baseline users migration and current users model were independently compared before authoring the test.

The main database harness runs this check after migration and before backup/restore. Reports contain check outcomes, never passwords, hashes or database URLs.

Hosted run https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46415172761 checked source `e2eb854edad250cf12662643b8751d8518f46625` on Node v24.22.3 and PostgreSQL 16. All 75 security tests, seven engineering tests, both builds, actual corporate credential persistence/login checks, migration and backup/restore passed. TypeScript (283 diagnostics) and static enforcement failed as expected from the open register. No failed gate was waived. Actual JSON is retained in `evidence/hosted-credentials-46415172761.json`.

Earlier runner reports captured the dirty-tree flag after generated evidence changed, so that flag included derived report changes. The runner now captures source commit/dirty state before verification and records post-check dirty state separately. Historical reports retain their original values; no retrospective green-status rewriting is performed.

Also hardened both test-database guards against URL query/fragment overrides; a new negative test rejects a loopback-looking connection string with a remote host override before contact. Synthetic test database flags, username/database name and loopback restrictions remain mandatory.

## Recovery and limits

Checkpoint: `5e9f9ebfeefe3aeef12a8d80038778b0aed6449b`, tag `codex/post-access-token-contracts`, retained bundle `access-token-contracts-5e9f9eb.bundle`. Earlier commits and bundles remain intact. Publication uses the official GitHub connector with exact staged-tree comparison and non-force branch updates; the obsolete developer service is not used.

Corporate login still requires durable session issuance and default-deny private API protection. Database fixture checks do not prove complete HTTP login, cross-tenant authorization or browser workflows. The legacy generic users table is not yet tenant-aware. The source remains release-blocked by the recorded compiler and security findings. No staging deployment, production database, DNS, hosting configuration or existing deployment was modified.
