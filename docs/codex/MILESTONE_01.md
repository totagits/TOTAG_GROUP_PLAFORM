# Codex Edition — engineering rehabilitation milestone 01

> Historical local milestone. [Preserved publication and actual hosted database verification](PUBLICATION_AND_HOSTED_QA.md) supersede the publication/database blockers below.

Date: 2026-11-30. Management authorization: WP-00 completion and continuous approved rehabilitation, with milestone reporting. Staging deployment and production changes remain unauthorized.

## Outcome

Implemented the engineering foundation and initial configuration, authentication and payment corrections in the existing independent checkout. Original assessment commit `ee67867744b608577d3b7fd7e678447857f0610b` remains in local history. No project recreation, baseline replacement, production branch update, DNS change or deployment occurred.

**WP-00 is not complete:** live PostgreSQL integration/recovery and remote CI remain unverified. **The platform is not release-ready:** 284 TypeScript diagnostics and unresolved security findings remain. No complete rehabilitation package is represented as accepted or security-complete by this milestone.

## GitHub access and publication

Repository reads succeed. The previous branch-creation HTTP 403 is resolved: the GitHub connector successfully created `codex/enterprise-platform` at the verified original baseline. A subsequent read confirmed the remote head is `4ea1b1824480943b96187ed51d05ef8edb8845bd`.

Remote URL: https://github.com/totagits/TOTAG_GROUP_PLAFORM/tree/codex/enterprise-platform

**That remote branch does not yet contain `ee67867` or this milestone.** Local `git push --set-upstream origin codex/enterprise-platform` failed because the host cannot resolve `github.com`. GitHub CLI also reports its separate saved authentication as invalid. Browser sign-in successfully changed the connector's write access but did not enable the local Git transport.

Creating the remote ref directly at `ee67867` returned HTTP 422, `Object does not exist`, because its local Git objects have not been uploaded. The available primary commit-creation action does not expose original author/committer metadata, so it cannot safely be assumed to reproduce the exact commit SHA. Do not replace the requested history with newly generated lookalike commits. An alternate connected developer transport reported expired authentication; a reconnection control was requested while independent local work continued. No token was requested in chat, retrieved from browser storage or committed.

There is no remaining demonstrated repository branch-write permission deficit. Remaining publication blockers are Git transport/network/authentication and the exact-object-transfer capability. The source-controlled CI file may require workflow write authorization when publication becomes possible; that permission has not been exercised or verified.

## Implemented changes

| Area | Actual implementation | Verification boundary |
|---|---|---|
| Runtime and dependencies | Node 24 engines/.nvmrc; ES2022 TypeScript target; Vite placed in dev dependencies; TypeScript pinned to existing 5.6.3; pg declared directly at existing 8.17.2 | No dependency package versions changed; root declarations match lockfile |
| Reproducible install | Copied package cache into workspace; fresh `npm ci --offline` with lifecycle scripts enabled | 741 packages installed; no use of source node_modules for the clean verification |
| Native dependencies | Executed bcrypt hash/compare and esbuild transform on fresh dependencies | Passed; no provider/database involved |
| Configuration | Shared validated environment configuration; mandatory environment, PostgreSQL URL and signing key; loopback default binding; field-only error messages | Behavioral positive/negative tests, including malformed URL and no credential disclosure |
| Secret fallbacks | Removed database URL and SaaS/catering signing-key fallback literals | Other source credentials and historical exposures remain open; no production rotation attempted |
| Demo seeding | Removed app startup seed calls; guarded eight historical seed files' demo entry functions so they always reject | Shared guard behavior tested; all individual legacy module import paths were not executed against a database |
| API logging | Removed captured response-body logging in Express entrypoint | Other legacy credential-sensitive logs remain to remediate |
| Catering backend | Removed hardcoded fallback login branch; extracted active-record/bcrypt credential service with bounded input and plaintext-record rejection | Service behavior tests; complete DB-backed API login not yet executed |
| Catering frontend | Same-origin login helper; removed hardcoded server target, fabricated tokens, offline/static success and autofill code; validated server identity; cleared stale local state after failure | Mock HTTP behavior tests, including offline/401/HTML/503/malformed identity; browser E2E not yet executed |
| Development endpoints | Removed development credential-retrieval and password-reset route blocks | Source removal reviewed; exhaustive private-route authorization still pending |
| Payment integrity | Removed simulated MTN/Orange initiation and verification success; unavailable providers explicitly reject and are not advertised as supported | Current service behavior tests reject both providers; this is not a functioning live payment integration |
| Container source | Candidate Dockerfile uses Node 24, npm ci and nonroot runtime; explicit container binding | Container build/run blocked by unavailable engine; dev dependencies retained because legacy production imports still depend on Vite |
| Test database isolation | Added separate Compose project, named synthetic DB/user/volume, loopback port 55432 and mandatory test-only password | No Compose services launched |
| Database verification harness | Empty-database migration, exact numeric/rollback probes, dump/restore into generated separate database, restoration comparison and hashes | Authored and syntax-checked; actual SQL/dump/restore NOT EXECUTED |
| Verification runner/CI | Runs all engineering/security/build/type/static/database steps, records results independently, exits nonzero on failures or blockers; branch-scoped CI with read-only repository permission and no deployment | Runner executed locally; remote CI NOT EXECUTED |
| Source review scanner | Sanitized targeted findings by location/category; no matched values; fixture classifications remain review leads; enforcement fails unresolved high patterns | Not a comprehensive secret/advisory/penetration scanner |
| Checkpoints | Original assessment retained; local source commits and bundle recovery checkpoint | Remote backup/publication still outstanding |

## Executed evidence

| Check | Result |
|---|---|
| Fresh offline clean install, lifecycle scripts enabled | PASS — 741 packages |
| Manifest/lock reconciliation | PASS — no dependency version changes |
| Native bcrypt and esbuild checks | PASS |
| Engineering checks | PASS — 6 tests |
| Current security behavior checks | PASS — 29 tests |
| Historical baseline characterization | PASS — 3 checks; two reproduce old payment defects, separate from current security acceptance |
| Build against fresh offline-installed dependencies | PASS — frontend/backend |
| Local all-check runner | FAIL overall by design; failures are retained, not converted to a green baseline |
| TypeScript | FAIL — 284 diagnostics, original measurement 294 |
| Targeted static source enforcement | FAIL — unresolved review leads; inspect `security-review.json`; fixture matches are not an accepted risk waiver |
| Database target safety tests | PASS — included in six engineering tests; remote/prod-name/wrong-user targets refused before contact |
| Actual PostgreSQL migration/backup/restore | BLOCKED — no running engine or native PostgreSQL server/tools available |
| Docker Desktop startup | FAILED — CLI reports `Docker Desktop terminated unexpectedly`; Linux engine pipe remains absent |
| Remote CI and browser E2E | NOT EXECUTED |
| Production, real providers, email/SMS and customer data access | NOT EXECUTED |

`evidence/verification-run.json` is the current integrated result. It records the source commit and whether source changes were uncommitted at execution; this milestone's checks were run on the intended working changes before committing them. Compiler locations/codes and build sizes are captured separately. Raw local runner logs stay in the ignored recovery directory rather than the public report. Historical assessment evidence remains intact.

The baseline inventory generator now reads immutable original Git blobs, preventing rehabilitation changes from contaminating baseline measurements. It writes `baseline-git-inventory.json` and `baseline-git-routes.csv`, retaining the earlier workspace-based snapshot. Canonical Git-blob hashes can differ from historical Windows working-file hashes due to line endings; do not compare them as if they represented the same byte encoding.

## Known limits and next engineering work

Worker universal credentials and unsafe worker credential-change routes remain open. The generic corporate login still has plaintext comparison. Token contracts, session revocation, MFA, tenant permissions/delegation, default-deny private routes and persistent audit need further implementation. Catering service tests do not prove all private endpoints are protected. Browser token storage is still localStorage pending session migration.

Other payment/billing flows and provider adapters still require review. Disabling the standalone simulated mobile-money service does not verify Stripe/Flutterwave, settlement, idempotency, webhooks or accounting. No live merchant eligibility is assumed. Historical source/demo credentials remain in disabled scripts and Git history; no broad exclusions were introduced to hide them.

Runtime schema creation and Stripe initialization still occur in legacy imports. The application was deliberately not started. The initial migration does not cover all current table declarations. No real/customer data migration was attempted. The authored SQL probes test PostgreSQL mechanics, not application accounting integrity or tenant enforcement; the harness explicitly records that distinction.

WP-00 closure needs actual isolated database integration/recovery and remotely executed CI evidence. Continue approved WP-01/02/03 configuration/backdoor/credential work, then unify identity and route/tenant enforcement, with durable persistence and migration reconciliation before a full application smoke test. No new management approval is requested for routine corrections.

## Decisions and recovery

See `ADR-0001-isolated-rehabilitation.md`. Existing functional modules remain in place; simulated authentication/payment paths were removed because they did not provide legitimate secure business functionality. Institutional data remains outside the central platform. Palette changes, statutory payroll values, new paid services and staging infrastructure decisions have not been assumed.

Official upstream Action documentation was checked for this new CI workflow: https://github.com/actions/checkout, https://github.com/actions/setup-node, https://github.com/actions/upload-artifact. Newly selected v7 actions are pinned to observed commit SHAs. These changes add no production deployment job.

Recovery starts from the original baseline tag or the retained assessment commit. The final milestone commit and `codex/milestone-01` tag identify this source checkpoint. The ignored recovery directory holds an incremental Git bundle and SHA-256 manifest; it requires the known baseline already present. Verify the bundle before fetching it into a new recovery branch. Never reset or clean the Harness working directory to recover Codex work.

Modified files are enumerated in `evidence/milestone-01-files.json`; local `git show --stat` provides the exact committed inventory. Source preservation verification compares the Harness branch/status/content hashes without copying its working changes into this repository. Production systems, databases, DNS, hosting settings and existing deployments were not modified.
