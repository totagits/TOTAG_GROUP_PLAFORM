# TOTAG Enterprise Platform — Codex Edition

> Historical initial assessment of baseline `4ea1b18`. Current status: [publication and hosted verification](PUBLICATION_AND_HOSTED_QA.md), following [milestone 01](MILESTONE_01.md). Original assessment commit `ee67867` is retained.

## Initial assessment and proposed implementation strategy

Assessment date: 2026-11-30. Status: initial assessment; not release-ready.
Governing specification: [Enterprise Transformation Master Prompt](MASTER_SPECIFICATION.md), especially sections 62–64 and 69. This package does not modify application behavior. Major implementation awaits management acceptance of this assessment and the next work package.

## 1. Executive assessment

The baseline has substantial reusable React interfaces, a PostgreSQL/Drizzle data model, subsidiary workflows, SaaS subscription scaffolding, and payment/email adapters. It is not yet a demonstrated secure enterprise operating system. Independently confirmed source defects include authentication backdoors, plaintext password comparison, unrestricted worker credential changes, payment simulation, memory-only business records, runtime DDL, unsafe configuration fallbacks and inconsistent tenant governance. Synthetic executed payment tests reproduce false payment success.

Retain the modular-monolith direction and existing business knowledge. Establish configuration, identity, route protection, persistence and financial integrity before expanding dashboards or commercializing institutional services. This assessment concerns original commit `4ea1b1824480943b96187ed51d05ef8edb8845bd`; it does not measure or judge the separate, uncommitted DeepSeek implementation.

## 2. Access, baseline and isolation

| Item | Verified result |
|---|---|
| Coding agent | Codex session with direct shell, file editing and automated execution; separate `codex` executable absent from PATH |
| GitHub repository | `totagits/TOTAG_GROUP_PLAFORM`, public; metadata reports admin/push permission |
| Baseline | Local and GitHub commit SHA agree; message: Fix package.json invalid trailing comma blocking Coolify npm install |
| Independent branch | `codex/enterprise-platform`, created locally from the exact baseline |
| Independent checkout | `C:\Users\MichaelGwoah\Documents\Codex\2026-11-30\new-chat\totag-codex` |
| Independence mechanism | New Git repository, copied object files, separate index, refs and working tree; no Git object alternates or hardlinks created |
| Source working tree | `harness/development`, 43 dirty/untracked files at preservation-manifest capture; no source changes copied |
| Remote publication | BLOCKED: connected GitHub integration returned HTTP 403 on branch creation; GitHub CLI reports invalid saved authentication |
| Staging | `totag-codex-staging.totag.network` reserved as a proposal only; not provisioned or tested |
| Production | No production server, database, DNS, Coolify configuration or deployment accessed or changed |
| Test data | Deliberately nonroutable synthetic payment identifiers only; no database or outbound provider requests |

Windows blocked Git's normal local clone shell helper. The fallback copied only `.git/objects` into a newly initialized repository, then checked out the verified baseline. It copied no source hooks, environment files, working changes, dependency directory or Git configuration. An independent copy of existing local dependencies was subsequently attempted solely for diagnostic checks; it is not a clean-install certification. No source `node_modules` files were edited or shared through a writable link.

## 3. Measured baseline and limitations

| Measurement | Observed |
|---|---:|
| Baseline tracked files | 645 |
| Source-like files considered by static extractor | 236 |
| Lines in those files, including SQL and blank lines | 122,932 |
| Literal one-line Express/router declarations found | 241 |
| Drizzle `pgTable` declarations found | 83 |
| Frontend page files | 90 |
| SQL migration files | 1 |
| Lockfile dependency package paths | 741 |
| Tracked GitHub Actions workflows | 0 |
| Manifest/lock root declaration differences | 3 |
| TypeScript diagnostics on copied dependencies | 294 |
| Build on copied dependencies | Passed |
| Main emitted JS / gzip bytes | 3,921,022 / 802,154 |

`evidence/static-inventory.json` contains every extracted route, table, frontend page, dependency version, source hash and review indicator. `evidence/routes.csv` is the review queue. Route extraction is intentionally lexical: multiline/dynamic declarations and mounting relationships can be missed. These are inventory counts, not proof that 241 routes are safe or that 90 pages work. Middleware remains explicitly unreviewed in the generated queue until handler-level review. No comprehensive penetration test, browser acceptance suite or production-data assessment has occurred.

The single migration is a substantial initial schema migration, despite its narrow filename. The extractor finds 51 SQL table-creation names and 32 of the 83 current Drizzle table names without corresponding creation in that migration. This is a source reconciliation lead, not proof of the state of any deployed database. Runtime DDL in catering and storage requires reconciliation against it.

Static indicators are review leads, not vulnerability totals: 3 configuration-fallback matches; 5 credential-comparison matches; 110 DDL matches (including legitimate migration SQL); 19 memory-map/storage matches (some legitimate transient data); 39 browser-auth-storage matches; 2 console-audit matches; 17 payment-simulation review matches; 4 recovery-route matches; 6 seed invocation matches. Do not compare these categories directly with historical 24-check or 72-finding scanners.

## 4. Functional inventory and business gap analysis

All existing items below are source-observed, not end-to-end certified. The machine inventory supplies the detailed page/table/route lists.

| Domain | Existing evidence | Required gap and disposition |
|---|---|---|
| Public website | Home, corporate sections, contact, subsidiary service pages, carousel/content schema and CMS component | Retain verified content/assets; refactor editorial authorization, routing, SEO, accessibility and content publishing; verify inquiry-to-CRM persistence |
| Executive/organization | Executive dashboard, corporate RBAC client, tenant hierarchy and departments | Refactor to database-derived metrics and server permissions; develop effective-dated positions, cost centers, delegated authority and drill-down evidence |
| HRMIS | Employees, attendance, leave, performance/recruitment/training schemas and HR module pages | Retain schema knowledge; prove approval and tenant workflows; develop complete onboarding/offboarding and controlled employee documents |
| Payroll | Payroll table and `shared/payroll.ts` calculation module | Replace unapproved default statutory parameters with approved effective-dated configuration; use exact monetary arithmetic, locking, reconciliation and bank-file controls |
| Finance | Chart of accounts, ledger, AP/AR, budgets, cash flow and bank schemas; FIMS pages | Refactor into transactional balanced journal posting, immutability/reversal, periods, settlement controls and auditable statements; account existence alone does not prove accounting integrity |
| Procurement | Vendor/PO schemas, FIMS pages, memory-backed generic procurement store | Replace memory persistence; implement requisition, budget reservation, approvals, receiving, invoice matching and segregation of duties; sealed bidding requires a separately verified design |
| Inventory/assets | Stock, equipment, TGM inventory, assets/maintenance schemas | Retain and integrate; prove atomic movements, valuation, stocktaking, depreciation, custody and disposal |
| Projects/contracts | Contract and project interface/schema fragments, institutional contracts | Integrate CRM→contract→project→invoice; develop amendments, milestones, acceptance and profitability controls |
| Documents/records | Documents schema and HR documents page | Refactor authorization; develop private object storage, versioning, classification, retention, signed download controls and upload screening |
| CRM | Inquiry/customer/party records and service requests | Integrate quote/opportunity/contract pipeline, contact history, consent, follow-ups and account ownership |
| Catering | Dedicated router, staff, inquiries, quotations, events, tasks, incidents, invoices and audit schema | Retain legitimate workflow; replace fallback authentication, runtime DDL and float-based totals; integrate recipes, ingredient planning, procurement, stock and profitability |
| Agriculture | Farm pages, dashboard, crops/livestock, equipment, tasks, market and field portal | Refactor identity/offline storage; develop traceable farmer→harvest→aggregation→quality→purchase→sale chain and approved forest safeguards |
| Agribusiness incubation | No dedicated cohort/readiness/graduation model identified in inspected schema | Newly develop enterprise applications, cohorts, diagnostics, plans, mentoring, services, market links, safeguards and graduation; model TOTAG trading and independent SME direct sales as distinct configurable arrangements |
| General merchants | Product/order/payment/delivery/credit schemas, TGM wholesale/retail/suppliers dashboards | Retain domain data; integrate exact pricing, stock reservations, GRN, returns, invoices, receipts and delivery documents |
| IT Services | Product/service public pages and SaaS foundations | Develop commercial project/support/SLA/release/repository/environment inventory and billable implementation/training/hosting workflows |
| SaaS | Tenants, users, modules, subscriptions, invoices, settings/reports and Stripe integration | Refactor identity/billing/entitlements; develop independent deployment inventory, contractual grace periods, support and health metadata integration |
| Institutional products | Product-oriented website context; no verified central deployment lifecycle | Integrate RIA, ADA, HIAU, J&J and FDA through authorized service metadata; keep student/patient/government databases independent |
| Other existing divisions | Cargo, petroleum, solar, stationery, construction pages and related tables/routes | Retain pending owner scope decision; secure current endpoints and preserve records; do not silently retire working services |
| Workflow/audit/notifications | Workflow/instance/audit schemas, console audit helper, email provider code | Retain useful models; implement enforced transitions, durable audit/outbox, retries and accurate provider-accepted versus delivered states |
| Mobile/PWA | Install banner, offline-sync utility, field worker portal | Retain selectively; require role-aware cache policy, user-bound encrypted storage where justified, logout purge, conflict resolution and interrupted-sync tests |

## 5. Technical and infrastructure inventory

React 18 + TypeScript + Vite + Wouter render a single-page application. Radix/Tailwind, React Hook Form, Zod, TanStack Query, Recharts and Leaflet are reusable foundations. `App.tsx` eagerly imports many pages; no route-level lazy-loading design was found in that file. Preserve routing compatibility while measuring asset budgets before refactoring.

Express assembles routes through `server/index.ts` and `server/routes.ts`, mounting SaaS and catering routers. The latter files combine routing, business rules, provider work and persistence concerns. `storage.ts` and `saasStorage.ts` use Drizzle/PostgreSQL, but worker, cargo and procurement records also use process memory. JWT and bcrypt are used inconsistently across domains. The SaaS factory explicitly selects database storage, so the mere presence of `MemSaasStorage` does not establish that it is the active SaaS backend.

`server/db.ts` imports `pg` directly, but `pg` is not declared as a direct manifest dependency; examine lockfile peer/transitive resolution before correcting it. Vite appears under runtime dependencies in the manifest and dev dependencies in the lock root; TypeScript range versus exact pin also differs. No `engines` standard or test script exists in the baseline manifest.

Dockerfile uses Node 20 Alpine, `npm install` and a runtime carrying the builder dependency tree; local runtime is Node 24.7.0/npm 11.5.1. Compose specifies PostgreSQL 15, exposes host port 5432 and includes Nginx with host 80/443. It must not be launched on this host as-is. The supplied roadmap's Node 24/PostgreSQL 16 candidates require patch/support compatibility verification before implementation; no major upgrades have been made.

Provider code includes Zoho SMTP/OAuth, Stripe/Replit sync, mobile-money placeholders, and Flutterwave/MTN shared types. Their presence does not establish merchant eligibility, live configuration, provider correctness or customer contractual suitability. No real provider or production account was contacted. `evidence/static-inventory.json` is a lockfile dependency inventory, not a standards-complete SPDX/CycloneDX SBOM or current advisory audit.

## 6. Threat model and privacy assessment

Assets: corporate identities, payroll, bank/payment records, procurement approvals, confidential documents, customer contracts, tenant data and commercial deployment metadata. Trust boundaries: public browser→API; API→database; API→providers; background worker→tenant resources; control plane→institutional installations; operator→deployment/secrets.

Primary threats are credential forgery/reuse, unauthenticated object access, tenant identifier manipulation, forged payment settlement, replay/duplicate posting, unauthorized privilege delegation, data loss after restart, accidental source-secret disclosure and excessive collection of institutional records. Do not trust browser role labels, hidden links, user-provided tenant IDs, provider redirect pages or console logs as security evidence.

Classify public content as public; operational contacts as internal; personnel, finance and contracts as confidential; credentials and recovery material as restricted. Institutional patient/student/government data stays in its separately authorized customer environment. Existing source fixtures contain realistic business/person details of unverified provenance; do not copy them into synthetic datasets or publish them as confirmed clients. Recovery artifacts must contain no secrets or real customer exports.

## 7. Prioritized vulnerability register

Severity reflects source impact, not production exploit validation. Locations refer to unchanged baseline files; credential values are deliberately omitted. All findings remain OPEN in this assessment-only package.

| ID / priority | Evidence and risk | Proposed correction / acceptance |
|---|---|---|
| SEC-01 Critical | `server/cateringRoutes.ts:482–493` signs staff tokens after a hardcoded credential branch | Remove fallback; database identity only; test wrong credentials, disabled users and missing DB fail closed |
| SEC-02 Critical | `server/routes.ts:2361–2368` accepts shared worker credentials | Remove shared credentials; durable individually hashed identity; prove every old bypass fails |
| SEC-03 Critical | `server/routes.ts:2383–2394` changes worker password using caller-supplied phone without authenticated ownership | Require subject-bound session, current credential or single-use recovery; reject cross-user changes |
| SEC-04 Critical when reachable | `server/db.ts:10` has a credential-bearing database URL fallback | Require validated DB URL; remove source literal; separately approve any production rotation after exposure review |
| SEC-05 High | `server/auth.ts:6`, catering secret declaration and verifier `:339` use fallback signing configuration and inconsistent token contracts | Explicit keys/algorithm/issuer/audience/purpose/claim checks; fail startup on missing mandatory identity configuration |
| SEC-06 High | `server/storage.ts:356–364` compares password directly | Hash credentials; separately approve legacy reset/migration; no plaintext fallback |
| SEC-07 High | `client/src/pages/catering/ops/login.tsx:37–88` creates local login state through fallback branches | Remove simulated login; backend authentication only; browser/API negative tests |
| SEC-08 High | `server/routes.ts:113`, `:2325`, `:2404` register sensitive cargo/worker handlers without route auth; no global auth in reviewed entrypoint | Default-deny private route boundary; reviewed public allowlist; object and permission tests for every private route |
| SEC-09 High | `server/mobileMoneyService.ts:26–110` returns simulated initiation and verification success | Disabled integrations return unavailable; verify signed/provider state, amount/currency/reference, replay and idempotency before posting |
| SEC-10 High | `server/tenantIsolation.ts` accepts role-based cross-tenant `targetTenantId`; audit helper is console-only | Explicit scoped/time-limited delegation with reason, approval and durable audit; negative cross-tenant tests |
| SEC-11 High | `server/saasStorage.ts:23–70`, `server/routes.ts:85`, `:2319` hold procurement/cargo/worker records in memory | Controlled migrations and transactional repositories; restart persistence tests; recoverable legacy capture where authorized |
| SEC-12 High | `server/index.ts` starts seed functions without an explicit production seed gate | Dedicated synthetic seed command and environment guard; production-like startup creates no demo identities |
| SEC-13 High | `server/cateringRoutes.ts:8–60` and storage contain runtime DDL | Complete versioned migration chain, reviewed upgrade path and migration role; runtime user cannot create schema |
| SEC-14 High | `server/index.ts` logs captured API JSON bodies; worker handlers log authentication context; SaaS debug storage serializes arguments | Structured allowlisted metadata; synthetic canary tests prove no credentials/recovery/payment details leak |
| SEC-15 High | Compose publishes PostgreSQL on host 5432 and baseline ignore rules omit `.env` | Private service networking; explicit environment/recovery ignores; secret scan before any push |
| SEC-16 High / integrity | Catering totals use JS `toFixed`; payroll hardcodes default statutory parameters; ledger schema does not establish enforced balanced posting | Exact money service; approved effective-dated payroll; atomic balanced journal service with reversals and period locks |
| SEC-17 Medium | `server/index.ts` CORS permits substring domain matches | Exact configured origin allowlist; reject lookalike domains; verify CSRF policy for cookie sessions |
| SEC-18 High / recovery | `server/auth.ts:187–204` reset JWT is not subject-bound or persisted/single-use | Hashed opaque recovery challenges, account/session binding, expiry and atomic consumption |
| SEC-19 High / authorization review | `server/saasRoutes.ts:651` password change trusts body user ID, although it does verify the old password | Bind change to authenticated subject; retain old-password verification; rate limits and session revocation; do not mislabel as a passwordless reset |

No claim is made that every secret, IDOR, XSS or SQL injection has been found. Current advisory scanning, exhaustive API review, active provider verification and independent penetration assessment remain outstanding.

## 8. Proposed target architecture

Adopt a modular monolith using the current React/TypeScript, Express, Drizzle and PostgreSQL stack. Record this as a proposed ADR until management acceptance. Introduce no Kubernetes or microservice dependency.

Public pages and the protected ERP share the product deployment, with separate layouts and bundles. A discreet navigation path can lead to the ERP, but every private API independently authenticates and authorizes. Modules own domain services/repositories rather than invoking each other's tables arbitrarily. Shared identity, organization, workflow, audit, documents, notifications, payments and reporting services enforce common policy. Use a transactional outbox and database-backed durable jobs initially; add Redis only for measured requirements.

The central SaaS control plane stores institution, contract, subscription, product, release, deployment, endpoint, health and backup metadata. Dedicated customer apps remain separate. Connections require explicit service identities, scoped permissions, credential rotation and approved data contracts. No automatic broad administrative record access.

Proposed data flow: browser→validated API→subject/tenant/permission policy→domain service→transactional repository→PostgreSQL; committed events→outbox→worker→approved provider. Correlation IDs connect request, audit and job events. External side effects do not occur in the middle of a financial database transaction.

## 9. Proposed database architecture

Identity: users, password credentials, sessions, MFA factors, recovery challenges, roles, permissions, role-permission grants, memberships and expiring delegations. Organization: organizations, subsidiaries, departments, positions and effective-dated assignments. Every tenant-owned table has an explicit tenant foreign key; tenant+record composite uniqueness and foreign keys prevent cross-tenant relationships. Approved executive oversight is a scoped grant, not a role-name bypass.

Finance: journal headers/lines, periods, currencies/exchange-rate snapshots, accounts, invoices/items, allocations, payments, receipts, reconciliation and reversal relationships. Use `numeric` and decimal strings or checked integer minor units through authoritative arithmetic. A posting transaction validates balanced debits/credits, permission, period, currency, source reference and idempotency. Posted entries are immutable. Snapshot FX inputs; do not recalculate historical books using today's rate.

Operational aggregates: requisitions/approvals/POs/receipts/matches; stock movements and reservations; assets/custody; people/leave/payroll runs; contracts/projects/milestones; farmer/harvest/lot/quality/aggregation/trade; catering event/recipe/ingredients/costs; incubator enterprise/cohort/assessment/service/graduation; SaaS institution/subscription/deployment/support. Shared documents, audit, workflow, outbox and notifications link through tenant-aware references.

Incremental migration order: reconcile baseline schema on an empty synthetic database; establish migration journal and checksums; introduce identity/organization/audit; persist memory-backed aggregates; add integrity constraints after duplicate/orphan reports; migrate modules individually. Evaluate PostgreSQL RLS as defense in depth with transaction-local tenant context, role restrictions and pool-leak tests. RLS is proposed, not implemented here.

## 10. Proposed identity and authorization

Prefer established OIDC-compatible identity where operationally suitable; otherwise retain a reviewed common implementation using bcrypt/Argon2id and server-side revocable sessions. Final provider/self-hosting choice needs cost, availability, maintenance and recovery review. First centralize contracts so migration does not require every domain to redesign login.

Browser sessions should use secure HttpOnly cookies, explicit SameSite policy, CSRF controls and session rotation. Service/API tokens need explicit algorithm, issuer, audience, purpose, subject, expiry and tenant claims. Password/reset/email-verification/service tokens must be non-substitutable. Authorization reads current membership/permissions and delegation state; suspended accounts and revoked sessions fail immediately. Protect privileged accounts with MFA and recovery procedures. No application may grant its caller self-escalation rights.

Each route declares public or required action/resource policy. Repository calls require trusted tenant context. Separate ordinary tenant access, approved group oversight and institutional support access. Add throttles, account-enumeration protection, security-event audit and credential-change notifications.

## 11. Proposed UI/UX direction

Retain approved official TOTAG assets. Propose charcoal/slate surfaces, white content panels and a restrained accent sampled from the approved logo; validate contrast and get palette acceptance before rollout. Do not adopt navy/gold/white by default. Use sidebar ERP navigation, role-aware menus, breadcrumbs, search, reusable tables/forms and contextual approval actions. Make empty/error/offline states explicit. Metrics link to authorized records rather than display fixture totals.

Split public and ERP routes with lazy loading; optimize images and typography; test keyboard navigation and screen readers toward WCAG 2.2 AA. Establish representative Liberia mobile/network test profiles before accepting LCP 2.5s, INP 200ms, CLS 0.1 or API p95 500ms as measured commitments. Offline work must exclude confidential bulk caching by default.

## 12. Implementation work packages and acceptance

These retain the governing prompt's identifiers. They are proposals for this independent branch, not claims about Harness completion. Each package ends with files, executed results, residual risk and recovery evidence before acceptance of the next package.

| Package | Scope | Acceptance gate |
|---|---|---|
| WP-00 | Baseline, inventory, threat model, QA, dependency consistency, runtime and recovery foundation | Reproducible clean install/build/typecheck, reviewed route inventory, categorized scanner output, synthetic backup/restore and baseline evidence; this initial assessment is only the first portion |
| WP-01 | Validated config, source credential removal, integration availability and seed guards | Missing mandatory configuration fails closed; no production demo seeds; no secret literals; legacy credential transition/rotation documented separately |
| WP-02 | Remove server/client backdoors and universal worker access | Old bypass credentials rejected; normal individually provisioned login works; no credential log leakage |
| WP-03 | Hashed identity and secure credential/recovery flows | No plaintext validation; ownership enforced; reset expiry/single-use/races tested; sensitive changes revoke sessions |
| WP-04 | Shared identity/token contract | Forged, wrong-purpose/issuer/audience/algorithm, malformed and expired tokens rejected across all domains |
| WP-05 | Private API default-deny and resource authorization | Every extracted and dynamically mounted route reviewed; intentional public allowlist; direct API negative tests for sensitive actions |
| WP-06 | Tenant repositories, grants and delegation | Two-tenant fixtures reject reads/writes/export/job/cache/file leakage; delegated access expires and is audited |
| WP-07 | Revocation, refresh/session lifecycle, MFA, rate limits, key rotation | Logout/suspension/credential change revoke access; refresh replay and factor recovery abuse rejected |
| WP-08 | Verified payments and truthful communications | No configuration returns unavailable; signature/amount/currency/replay/idempotency tests pass; provider acceptance distinguished from delivery |
| WP-09 | Isolated hardened deployment artifacts | Separate resources/secrets, private database/cache, nonroot container, readiness checks and no production bindings |
| WP-10 | Controlled migrations and restricted runtime DB role | Empty install and upgrade succeed; no startup DDL; constraints validated; rollback/restore exercised |
| WP-11 | Durable business/worker data | Restart and concurrency tests preserve records; atomic writes; migration reconciliation and recovery |
| WP-12 | Persistent audit, type debt, security closeout and CI | Zero unapproved TS errors; no unaccepted high/critical findings; required checks block release; recovery and regression evidence complete |

Execute WP-01–04 and critical WP-05 protections early, with no exposure of the legacy app during rehabilitation. Begin approved planning for tenant/schema constraints in parallel with identity design, but do not quietly expand scope past package gates.

After rehabilitation: shared enterprise services→corporate HR/finance/procurement/assets/projects/CRM→subsidiary integration→SaaS lifecycle→digital experience/PWA→staging UAT and commercial readiness. Preserve the seven phase outcomes in the master prompt. Each business domain needs its complete database-backed demonstration, not merely a page or CRUD table.

## 13. Automated testing and independent verification strategy

Use dependency-free Node checks for inventory, then meaningful unit/API/database/browser suites as foundations stabilize. Test two synthetic tenants, ordinary employee, finance preparer/approver, executive with constrained delegation and institution support identity. Cover unauthenticated requests, cross-tenant IDs, wrong token purpose, suspended users, privilege escalation, replay, duplicate payments, overdrawn stock, unbalanced journals, self-approval and recovery races.

Mandatory acceptance demonstrations remain those in master section 60: employee→leave approval; verified invoice/payment/receipt/journal/reports; requisition→receipt→matching→payment authorization; farmer→lot→sale; catering inquiry→event→costs→profitability; inventory receipt→sale→delivery→payment; institution→subscription→deployment→support; security rejections with durable audit.

Critical service coverage target is 80% plus explicit positive/negative requirements. Keep static assertions separate from behavioral security tests. Publish passed/failed/blocked/skipped/not-executed separately. Do not equate characterization tests reproducing vulnerabilities with security acceptance.

Executed commands and final results are in [verification evidence](VERIFICATION.md). Independent commands are provided for transparency; Codex owns execution and is not asking management to run them manually.

## 14. Data preservation and migration strategy

No production data extraction is authorized. Synthetic fixtures must use fictional names, `.invalid` email domains and deliberately nonroutable external identifiers. Do not run existing seed scripts, provider initialization, `db:push` or the application entrypoint during assessment: startup can seed, migrate and contact services.

Before each approved major package, commit the intended changes, record branch/SHA, capture relevant untracked work and hash a confidential recovery artifact. Never archive `.env`, real business exports or dependency directories into public Git. The Harness tree stays independently owned and untouched; preservation verification compares hashes without storing its contents in this branch.

Later authorized migrations require column/tenant ownership mapping, duplicate and orphan reports, immutable source snapshot, trial run, before/after counts and totals, stakeholder validation, recovery rehearsal and an explicit cutover decision. Plaintext credentials should usually force secure reset; do not silently accept historical plaintext after the transition.

## 15. Deployment and rollback strategy

No staging infrastructure is changed in this package. Future staging must use only the Codex branch, unique application/database/volume/network names, isolated secrets and synthetic data. The proposed hostname is `totag-codex-staging.totag.network`. DNS, certificates, reverse proxy and hosting require a separately authorized change; the proposed domain is not itself permission to modify them.

Build immutable images from reviewed commits; install from lockfile; run nonroot with least privilege; no public DB/cache bindings. Separate liveness from readiness, with database and queue readiness checks. No outbound email/SMS/payment in synthetic staging unless an approved sandbox is deliberately enabled. Add branch-scoped CI without production deploy jobs or `continue-on-error` on required checks.

Rollback uses the last verified image and a compatible migration strategy. Prefer additive migrations with application rollback compatibility; when incompatible, restore the verified synthetic backup into a new isolated database and switch only staging after validation. Never test destructive rollback against the shared/production database. Prove backup restore, financial reconciliation and smoke tests before any release request.

## 16. Resource and infrastructure plan

Immediate needs: working npm registry resolution or a validated offline package cache; GitHub connection allowed to create/push the requested branch; available isolated PostgreSQL runtime (Docker engine currently absent); browser test tooling after dependency recovery. These are blockers, not management requests to run development commands.

Proposed initial staging topology: one app container, one PostgreSQL instance, a database job worker, private file storage when documents are implemented, and encrypted off-host backups. Add Redis/independent services only after measurement. Check actual VPS free CPU/RAM/disk, current tenants, backup storage and concurrent workloads before approving staging capacity. Do not assume the KVM-2 host can absorb all services.

No cloud purchase or infrastructure allocation has been made. Operating costs are not yet priced: existing VPS incremental capacity, storage/backup, email/SMS, identity option, monitoring and payment-provider fees require workload/vendor/contract inputs. No fabricated dollar estimate is presented. RTO/RPO, uptime and performance targets remain proposals pending budget and owner approval.

## 17. Risks, assumptions and management decisions

| Decision / risk | Proposed resolution |
|---|---|
| Baseline is older than Harness changes | Compare from the specified original SHA; do not import or overwrite Harness fixes without explicit scope |
| Original baseline contains unsafe startup behavior | Keep it unexposed; static inspection and isolated pure-module tests first |
| Integration reports push rights but denies branch mutation | Reconnect/authorize GitHub write scope; local development remains recoverable |
| npm DNS and absent Docker prevent full baseline | Record blocked checks honestly; resume WP-00 after environment recovery |
| Central identity option and session migration | Approve shared contract first, then choose OIDC/self-hosted option through ADR |
| Statutory payroll and merchant eligibility unverified | Require owner/legal/provider-approved inputs before operational enablement |
| Institution data boundary | Keep operational customer data separate; metadata-only management by default |
| Branding direction | Approve logo-derived palette and sample workspaces before visual rollout |
| Operational targets and capacity | Approve realistic RPO/RTO, workloads, availability and cost envelope |
| Existing extra subsidiaries/services | Preserve pending owner prioritization; no silent feature removal |

Requested acceptance: approve this assessment and the proposed WP-00 completion scope (dependency/runtime reproducibility, QA and isolated recovery foundation), followed by the package acceptance gates above. Major application remediation has not begun. No deployment or production change is requested.
