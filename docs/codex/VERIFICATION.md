# Verification and recovery evidence

> Historical initial-assessment evidence. Current results are documented in [publication and hosted verification](PUBLICATION_AND_HOSTED_QA.md), following [milestone 01](MILESTONE_01.md); unchanged-source assertions below apply only to the first assessment.

Project: TOTAG Enterprise Platform — Codex Edition. Baseline: `4ea1b1824480943b96187ed51d05ef8edb8845bd`. Date: 2026-11-30.

## Executed results

| Check | Result | Interpretation |
|---|---|---|
| GitHub repository read and baseline commit lookup | PASS | Both returned the designated repository and exact baseline SHA |
| Independent branch creation locally | PASS | `codex/enterprise-platform` from original SHA, separate repository |
| GitHub branch creation, including retry after user sign-in | BLOCKED | HTTP 403 `Resource not accessible by integration`; repository metadata push permission does not grant this integration the mutation capability |
| Git CLI remote query on retry | BLOCKED | Cannot resolve `github.com`; saved GitHub CLI authentication also reports invalid token |
| Clean `npm ci --ignore-scripts --no-audit --no-fund` | BLOCKED, exit 1 | Initial run and retry with workspace cache failed; debug log confirms registry tarball `ENOTFOUND`, followed by npm `Exit handler never called` |
| Independent local dependency copy | PASS | Native copy completed with robocopy exit 3 (files copied plus extra destination entries; below failure threshold 8). Does not certify clean installation or complete lockfile fidelity |
| Static inventory | PASS | 645 tracked baseline files; 241 lexical route declarations, 83 table declarations, 90 page files, 741 dependency package paths; emitted sanitized inventory |
| Synthetic defect-characterization tests | 3 PASS, 0 FAIL, 0 SKIP | Two reproduce payment defects; one validates assessment boundary. These are not three security-acceptance passes |
| TypeScript `tsc --pretty false --incremental false` | FAIL, exit 2 | 294 diagnostics; no authorized exception. Detailed locations/codes in `typecheck-summary.json` |
| `npm run build` on copied dependencies | PASS, exit 0 | Vite frontend and esbuild backend completed; does not prove type safety, clean install or working business workflows |
| Main browser JS emitted file | MEASURED | `index-wSz8-GMj.js`: 3,921,022 bytes on this Windows filesystem; gzip 802,154 bytes. Vite console reports 3,918.89 kB before filesystem text transformations; JSON records actual emitted bytes |
| Container/database runtime | BLOCKED | Docker CLI present; Linux engine named pipe missing. No containers started |
| Source working directory preservation | PASS | Recorded branch/status/content hashes unchanged over final verification interval; see `harness-preservation.json` |
| Original app source/config diff | PASS | `server`, `client`, `shared`, package manifest/lock and deployment files unchanged from baseline |
| Real database, provider, email/SMS and production access | NOT EXECUTED | Deliberately outside authorized assessment environment |
| Browser/API end-to-end, cross-tenant DB, migration/restore, load/accessibility tests | NOT EXECUTED | Require isolated application/database foundation; no claims of acceptance |
| Complete secret scan, current dependency advisory audit, independent penetration review | NOT EXECUTED | Static review indicators are not substitutes |

Diagnostic dependency versions copied from the existing local tree: TypeScript 5.6.3, Vite 5.4.19, root esbuild 0.25.0; runtime Node 24.7.0/npm 11.5.1. No application server was started. Builds/typechecking did not import the application entrypoint into a running service.

## Evidence inventory

| File | Purpose |
|---|---|
| `MASTER_SPECIFICATION.md` | Complete attached 2,211-line governing mandate |
| `ASSESSMENT.md` | Executive report, inventories/gaps, threat model, findings, architecture, roadmap, acceptance and deployment/data-preservation proposals |
| `evidence/static-inventory.json` | Detailed source-derived routes/tables/pages/migrations/dependencies, review indicators and source integrity hashes |
| `evidence/routes.csv` | Route-by-route authorization review queue; mounting/middleware must still be reviewed |
| `evidence/typecheck-summary.json` | All 294 diagnostic source locations and TypeScript codes; no credential-bearing source excerpts |
| `evidence/build-summary.json` | Frontend bundle/gzip and server output sizes |
| `evidence/characterization.txt` | Actual Node test-run output |
| `evidence/harness-preservation.json` | Original branch dirty-file count, preservation hash and equality result; no source working changes disclosed |
| `scripts/codex/assess.mjs` | Dependency-free static inventory generator; never starts app or connects to services |
| `scripts/codex/characterize.test.mjs` | Executable synthetic payment-defect characterization and isolation boundary check |

The original source checkout was read only throughout. Its preservation manifest was captured after initial environment setup; the before/after equality proves the final assessment interval, not a claim that a pre-task snapshot was available. The full manifest lives outside this independent repository and contains hashes/paths only.

## Independent verification commands

Run only from the independent checkout. These commands document reproducibility; management is not being asked to execute them in place of Codex.

```powershell
Set-Location C:\Users\MichaelGwoah\Documents\Codex\2026-11-30\new-chat\totag-codex
git branch --show-current
git rev-parse codex/baseline-4ea1b18
node scripts/codex/assess.mjs
node --test scripts/codex/characterize.test.mjs
node node_modules/typescript/bin/tsc --pretty false --incremental false
npm.cmd run build
git diff 4ea1b18 --name-only -- server client shared package.json package-lock.json Dockerfile docker-compose.yml
```

Expect the characterization tests to pass while reproducing the known payment defects, TypeScript to exit 2, build to exit 0 on the copied diagnostic dependency set, and the final application-source diff to be empty. Never turn the defect-characterization assertions into a release gate requiring insecure behavior; replace them with secure rejection tests during WP-08.

Once network/package access is available, run clean dependency installation in a fresh independent directory with lifecycle scripts disabled first, inspect required native lifecycle steps, validate dependency versions against the lock and repeat checks. Do not mark the clean-install gate passed based on the existing copied directory.

## Recovery checkpoint

Local tag `codex/baseline-4ea1b18` points to the immutable original baseline. The assessment is committed separately on the requested local branch. `git log -1` gives the exact report commit; it is not remotely published while write access is blocked.

To revisit the baseline safely without discarding assessment changes, create a new branch in this isolated repository:

```powershell
git switch -c codex/baseline-review codex/baseline-4ea1b18
# Return to the assessment branch after review:
git switch codex/enterprise-platform
```

Do not run these commands in the Harness checkout. No source uncommitted changes, credentials or database backups were incorporated into this report commit. No destructive reset/clean is needed for recovery. Local Git history is the checkpoint; remote publication remains outstanding.

## Next package dependencies

Management acceptance of the initial assessment and WP-00 completion scope; working registry resolution or validated offline package cache; working isolated PostgreSQL runtime; GitHub repository write authorization. Architecture and security-control design can continue locally within approved scope, but major implementation requires the governing mandate's package approval.
