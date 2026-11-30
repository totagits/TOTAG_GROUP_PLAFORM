# Preserved publication and hosted PostgreSQL verification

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

Use git check-ignore --no-index when inspecting rules for the tracked sanitized environment template. Use esbuild's supported JavaScript API for backend verification on Windows and Linux. Emit sanitized verification/database JSON to the job log after all checks, retaining nonzero outcomes for TypeScript/security failures. Re-run hosted verification after publishing these corrections; do not mark their Linux results passed before execution.

The approved rehabilitation continues. Source configuration, identity, worker authentication, tenant enforcement, session security, payment verification, schema reconciliation and TypeScript debt still require completion. No staging deployment, production database, DNS, hosting configuration or existing deployment has been modified.
