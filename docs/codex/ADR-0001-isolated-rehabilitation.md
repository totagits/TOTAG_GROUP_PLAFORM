# ADR-0001: Isolated rehabilitation and fail-closed configuration

Status: accepted within management's approved engineering scope, 2026-11-30.

Retain the existing modular monolith and original baseline. All Codex work occurs in the existing independent repository on `codex/enterprise-platform`. Management authorized continuous engineering rehabilitation on 2026-11-30; the original mandate's minor/package approval cadence is superseded by milestone reporting. Staging infrastructure and production changes remain unauthorized.

Use Node 24 for local, CI and candidate container builds, with TypeScript targeting ES2022 rather than the historical implicit ES5 target. Pin the existing TypeScript 5.6.3 and keep the existing dependency versions; align Vite's declaration with the lockfile's development dependency. Package identity is `totag-enterprise-platform-codex`.

Central configuration requires explicit NODE_ENV, PostgreSQL URL and non-placeholder signing key. Default binding is loopback; container binding must be deliberately configured. No fallback database credentials or signing keys are accepted. Errors expose only invalid field names. This is an initial security slice; integration-specific settings and remaining source credentials still need review.

Historical demonstration seeds contain shared passwords, unverified business fixtures and personal-looking records. Disable all historical demo entry functions in every environment, and remove startup calls. Do not delete or alter any existing records. Dedicated isolated synthetic test fixtures will replace historical seeds. Retain catalog/module configuration seeds pending separate review, with no provider seed invoked by startup.

No application service is started during this milestone: reviewed legacy imports still perform runtime DDL and Stripe initialization. Configuration enforcement is not permission to run those imports against a real database. Further rehabilitation must remove runtime DDL and uncontrolled integration startup before an application smoke test.

Clean-install strategy: copy the existing user package cache into the authorized workspace and use `npm ci --offline` in a fresh verification directory. This avoids changes to host DNS and the source dependency directory. Validate native bcrypt and esbuild after lifecycle scripts run. Offline install proves reproducibility from that verified cache; it does not prove current advisory safety or online registry reachability.

Docker Desktop launch was attempted without changing containers, contexts, settings or services. The Linux engine remains unavailable; do not manipulate existing workloads or require host administrator changes implicitly. The new `compose.codex-test.yml` names a distinct test project/volume and binds only loopback port 55432. It has not been launched.

Remote branch creation now succeeds through the GitHub connector. Exact local commit publication additionally requires Git object transfer preserving metadata; never silently replace `ee67867` with a different commit. The local assessment history remains authoritative until remote SHA verification succeeds.
