# FA-02A — Enterprise identity architecture and security contracts

Baseline: 43f7cacddd94af2e729d8cc8768015817b2c65f6. Independent branch: chatgpt/fa-02-identity-rbac.
Status: design checkpoint; no implementation or live database change.

## Source inventory (active staging)
- staging/server.mjs: 17–26 exact origin/CSP; 31–44 bcrypt login and in-memory IP limiter; 45–54 database-backed session and logout; 55–65 session-bound JWT; 66–87 fixed area and task policy; 88 global synthetic audit access; 89 legacy API quarantine.
- staging/config.mjs: six fixed review roles, staging origin/DB identity and external integration exclusion; token TTL 60–900 seconds.
- staging/database.mjs: checksum-journaled transactional migrations, PostgreSQL 16 identity checks, separate migrator/application roles, 83 public-table readiness invariant. Legacy public tables have application SELECT grants; these are not tenant isolation.
- staging/bootstrap.sql: restricted DB connection and role privileges; no BYPASSRLS.
- staging/admin.mjs: six privately provisioned synthetic accounts; no dynamic administrative lifecycle UI.
- staging/assets/workspace.js: fixed role-dependent controls; UI visibility is not authorization.
- staging/assets/browser-guard.js: legacy route redirection, selected browser token removal and egress guard; not an authorization boundary.
- docker-compose.codex-staging.yml: verify-mode application, restricted DSN, read-only isolation mount, no migrator DSN in runtime.

## Risk register
ID | Finding | Required disposition
---|---|---
IAM-001 | Fixed role and area mappings cannot express nine subsidiary boundaries | Dynamic scoped assignments and deny-by-default checks
IAM-002 | Legacy public schema SELECT grants are broad | Do not expose legacy records; inventory and restrict grants after dependency testing
IAM-003 | Login limiter uses socket IP behind proxy and process memory | Design bounded durable account/IP throttling without trusting forged forwarding headers
IAM-004 | Existing auditor sees global synthetic tasks and audit events | Preserve synthetic behavior only; scope enterprise audit independently
IAM-005 | User provisioning is CLI-only | Authorized lifecycle UI and audited mutations; no default passwords
IAM-006 | Legacy role and tenant enforcement not exhaustively inventoried | Keep APIs quarantined; map each endpoint before activation
IAM-007 | Existing TypeScript 280 diagnostics/static-security failure | Carry release blockers forward; compare exact findings and remediate relevant paths
IAM-008 | Readiness requires exact migration journal and public table count | Additive migrations require explicit staged migration ceremony; no automatic live apply

## Design decisions
Reuse codex_staging.accounts identity and current session mechanism; legacy review roles remain compatibility-only and confer no enterprise permission by implication. New enterprise administration routes under /api/staging/iam must follow existing session and JWT checks. New HTML UI must use same-origin external script, safe text rendering and server authorization. No change to credentials of existing six review accounts. Explicitly authorize bootstrap of a synthetic IAM administrator through restricted migration/provision procedure before use; never infer privileges from job title or username.
Use a dedicated internal organizational namespace: headquarters and nine subsidiaries. External SaaS customers remain separate security tenants and out of initial implementation scope. Persist organizational units, positions, role definitions, permission catalog, scoped assignments and immutable administrative events. Positions do not confer permissions. Assignment scope must match organization and department; use composite foreign keys where needed. Dynamic roles select only registered resource/action permissions, not arbitrary endpoints.
No implicit group-wide access: group scope explicit, internal-only, no external tenant inheritance. Multiple assignments allowed; each request resolves authorized action and scope server-side, checks record ownership/scope in database query. Disabled users, roles, assignments and organizations deny access; changes effective on next request. Privileged mutation rechecks authorization transactionally; prevent self-grant, privilege escalation and last administrator removal; approval separation and delegated limits explicit. Record actor, action, scope, subject, timestamp and safe metadata in same transaction; no credentials or tokens in audit. No update/delete audit grants.

## Planned acceptance
B: additive organization/department/position schema and idempotent reference seeds for HQ, cargo, farm, petroleum, construction, merchandise, IT, catering, stationery, solar. No real people seeded. Explicit migration grants; test fresh and upgrade fixture, repeat apply, failure rollback, readiness and role isolation.
C/D: functional admin workspace plus server permission evaluator and persisted CRUD; test unauthorized requests, cross-subsidiary ID substitution, role escalation, inactive assignment, invalid inputs, concurrency and audit atomicity. Test permitted multi-subsidiary assignment and explicit HQ oversight; no external tenants accessible.
E/F: approval/authority lifecycle, legacy endpoint inventory, remediation; test self-approval denial and revocation. G: preserve 99 browser checkpoints, 75 security behavioral tests and 7 engineering tests; run independent gates and compare exact defects. No production release while independent gate fails.
Live deployment requires separate management authorization and documented DB backup, migration execution by restricted migrator, readiness and rollback plan. Code rollback alone cannot reverse schema journal changes.

## Limitations and carried-forward items
Complete legacy module/route/table inventory and full FA-00 audit are outstanding. FA-01 cinematic live acceptance 7/8, zoom unverified; no reported failures. Corporate claims evidence and live workspace/isolation verification remain open. No full corporate identity functionality claimed by this checkpoint. No production, DeepSeek, credentials, live records or infrastructure changes authorized.
