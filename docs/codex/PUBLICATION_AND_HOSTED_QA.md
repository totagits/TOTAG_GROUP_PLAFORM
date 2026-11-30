# Preserved publication and hosted PostgreSQL verification

Current rehabilitation updates: [token contracts](TOKEN_CONTRACT_MILESTONE.md) and [corporate credential storage](CREDENTIAL_STORAGE_MILESTONE.md). The publication history and earlier run measurements below remain historical evidence.

Date: 2026-11-30. This supersedes milestone 01's publication/database blockers.

## Publication verified

Branch: https://github.com/totagits/TOTAG_GROUP_PLAFORM/tree/codex/enterprise-platform

Published history merge: `bf03f80a4714a5718506887379fb32766bca1d0b`.

GitHub comparisons confirm the exact assessment commit `ee67867744b608577d3b7fd7e678447857f0610b` and source milestone `2f8eb82ddc835d35539fdf7632dbe0cbfcdfaab8` are ancestors. Neither was amended, replaced or discarded. The local checkout was fast-forwarded to that exact published merge after verifying imported Git objects against their SHA hashes.

The Windows command host still cannot resolve github.com and Docker Desktop still fails locally. Those limitations did not require additional repository permissions. A branch-scoped hosted GitHub Actions job imported the verified 127,596-byte source-only Git bundle, checked its SHA-256, verified both preserved commits, created a merge retaining all branch history and pushed only `codex/enterprise-platform` without force. No production or Harness branch was changed.

Publication run: https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46407514291

The one-time publisher workflow was retained in that merge to avoid modifying workflow files using its limited job token. It is removed in the next normal connector-authored commit after successful publication. This removes temporary transport scaffolding, not product code or commit history. Future branch commits can use the authorized GitHub connector and exact object verification rather than the restricted host's Git transport.

## First actual hosted verification

The publication job succeeded. Its separate verification job checked out the published source and ran online npm ci, tests, builds, static/type gates and a fresh PostgreSQL 16 service using only synthetic data. The verification job failed overall; failures were not concealed.

| Check | Actual result |
|---|---|
| Online clean dependency installation | Passed |
| Security behavior suite | Passed |
| Frontend build | Passed |
| Engineering suite | Failed: ignore-rule test did not account for the template already being tracked |
| Backend verification wrapper | Failed: Linux may install a native esbuild bin, while the wrapper invoked it through Node |
| TypeScript | Failed: 284 existing diagnostics |
| Static security enforcement | Failed: unresolved review leads |
| PostgreSQL migration and recovery harness | Passed |

The executed database harness applies the initial migration to an empty synthetic database, checks PostgreSQL exact numeric arithmetic and rollback, dumps the database, restores it to a separately generated synthetic database and verifies data and schema counts. It then drops only the generated restoration database. This verifies the described mechanics, not complete application accounting, tenant isolation or the 32 schema declarations missing from the initial migration.

Artifact: `codex-hosted-verification`, ID `15372562185`, retained on the run above. The artifact contains sanitized reports, not environment files, credentials or database archives. Local database/recovery tests remain unavailable; the hosted PostgreSQL run supplies actual execution evidence instead.

## Immediate corrections

Commit `c2d3f8e451d2baa46265af3d69ef5a051cc26fe0` uses git check-ignore --no-index for the tracked template, esbuild's supported JavaScript API for backend verification, and separate ignored reports for database-target policy unit tests. It removes the completed publisher workflow and emits sanitized verification/database JSON to the job log. All checks retain their real nonzero outcomes.

## Verified hosted rerun after corrections

Run: https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46409029657

Source: `c2d3f8e451d2baa46265af3d69ef5a051cc26fe0`; Node `v24.22.3`; isolated PostgreSQL 16. Online clean installation succeeded.

| Gate | Executed result |
|---|---|
| Engineering checks | Passed: 6 tests, zero failures/skips |
| Security behavior checks | Passed: 29 tests, zero failures/skips |
| Frontend build | Passed |
| Backend build | Passed on Linux after portability correction |
| Baseline SQL migration | Passed: 51 tables created in an empty synthetic database |
| Exact numeric and rollback probes | Passed; PostgreSQL mechanics, not application accounting acceptance |
| Database backup and restore | Passed; generated independent restoration database and verified synthetic contents |
| TypeScript | Failed: 284 diagnostics remain |
| Static security enforcement | Failed: unresolved review leads remain |

The integrated runner reports five passed gates, two failed gates and zero blocked/skipped/not-executed gates. The database report explicitly states application tenant isolation is not yet verified. CI remains failed and release-blocking; there is no waiver or green-status claim. Full executed JSON is preserved in `evidence/hosted-verification-46409029657.json` and the linked run.

The Windows host limitations remain local; authenticated connector publication and hosted Linux/PostgreSQL execution are now demonstrated. No further authentication intervention is needed for this working route.

The approved rehabilitation continues. Source configuration, identity, worker authentication, tenant enforcement, session security, payment verification, schema reconciliation and TypeScript debt still require completion. No staging deployment, production database, DNS, hosting configuration or existing deployment has been modified.
