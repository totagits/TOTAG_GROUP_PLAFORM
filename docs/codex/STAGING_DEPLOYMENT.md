> Historical first-rehearsal procedure. The current consolidated procedure is [Autonomous staging operations](AUTONOMOUS_STAGING_OPERATIONS.md). It keeps Basic Authentication enabled, uses a separate JWT header, and migrates through the local restricted maintenance channel, so the app does not need a migrator secret. Follow the current procedure for the live staging resource.

# Codex staging candidate

Scope: independent branch `codex/enterprise-platform`, domain **https://totag-codex-staging.totaggroup.com**. Production and DeepSeek are outside this procedure.

This is a **restricted synthetic review candidate**, not a completed enterprise release. Management can inspect the existing website and use real persistent review tasks with six staging roles. Legacy ERP writes, account registration, payments, email and external integrations return an explicit unavailable response. Existing frontend screens can contain legacy/demo presentation; those screens are not functional acceptance evidence. Use **/staging** for the verified role workflow. Existing full-repository TypeScript and security gates remain mandatory and visible separately.

## Image and database release contract

Docker runs Node24 as nonroot, copies only the built frontend and isolated staging server, includes curl, and does not import legacy startup, provider initializers or request-time DDL. The image defaults to `node staging/entry.mjs`. All83 current shared-schema tables are represented by the reviewed immutable initial SQL migration. This is a new staging-only migration lineage; do not point legacy migration tooling at this database.

Migrations use a dedicated restricted migrator, PostgreSQL16 identity validation, a nonblocking advisory lock, SHA256 journal validation and one atomic transaction for the complete pending batch plus grants. Concurrent migration attempts fail rather than race. Unjournaled nonempty databases, altered migration files, incomplete schemas and SQL failures stop deployment with exit1. Failed DDL and journal writes roll back together. Reports expose event names and SQLSTATE, never connection strings or SQL parameters.

Runtime uses a different role without CREATE, superuser, role-management or RLS-bypass permissions. It cannot update/delete the migration journal or audit events. Database roles remain scoped to this new resource; the script cannot prove host firewall isolation.

## Exact Coolify settings

Keep existing project/environment/application/repository/branch, Dockerfile build, port3000, HTTPS domain, private PostgreSQL16, and automatic deployment **disabled**. Do not change DNS or other resources.

| Setting | Required value |
|---|---|
| NODE_ENV | production |
| APP_ENV | codex-staging |
| PORT | 3000 |
| HOST | 0.0.0.0 |
| PUBLIC_BASE_URL | https://totag-codex-staging.totaggroup.com |
| ACCESS_TOKEN_TTL_SECONDS | 900 (accepted range60–900) |
| JWT_SECRET | independent randomly generated secret, at least48 characters |
| STAGING_DATABASE_HOST | exact private hostname of totag-codex-db, copied from its internal DSN |
| DATABASE_URL | private DSN for **codex_staging_app**, DB **totag_codex_staging**, port5432 |
| STAGING_MIGRATION_MODE | apply for the first controlled deployment; verify after initialization |
| MIGRATION_DATABASE_URL | private DSN for **codex_staging_migrator**, same host/database; required only for apply/release migration |
| Health | GET **/health/ready**, HTTP, localhost, port3000, expected200 |
| Health timing | interval15s, timeout5s, retries3, initial grace60s |
| HTTP Basic Authentication | disable on this app after the application gate is deployed; see below |
| Environment exposure | runtime only, **not build arguments**; no VITE secrets |
| Host ports | no published DB port; no direct published app port bypassing HTTPS proxy |
| Volumes | no production volumes; /app/run private ephemeral credential files only |

Do not add Stripe, SendGrid, SMTP, Resend, Paystack, PayPal, MTN/Orange or production-database variables. The validator rejects these populated key families and never imports their SDKs. Validate actual settings by the startup contract and readiness endpoint; existing configured variable names alone do not verify secret strength or DSN correctness.

DSNs require percent-encoded passwords, exact pinned hostname, database and restricted username. Query parameters/fragments and port overrides are rejected. Do not use postgres/resource-owner credentials as either application or migrator DSN.

## One-time database-owner step

This requires access to the **new staging database resource only**. No such Coolify/host session was available to the agent. The DB resource owner must run `staging/bootstrap.sql` with psql against `totag_codex_staging`; it prompts securely for the two new role passwords. The script stops outside the exact staging database and refuses duplicate role creation. It is intentionally an owner bootstrap, not a recurring migration. If roles already exist, inspect their privileges rather than dropping/resetting them.

Example from a staging-host checkout, with DB_CONTAINER set to the verified totag-codex-db container ID:

```sh
docker cp staging/bootstrap.sql "$DB_CONTAINER":/tmp/codex-bootstrap.sql
docker exec -it "$DB_CONTAINER" sh -c 'psql -U "$POSTGRES_USER" -d totag_codex_staging -f /tmp/codex-bootstrap.sql'
```

The copied file contains no passwords. Store generated role passwords in Coolify runtime secrets and populate the two DSNs. Do not paste credentials into chat or logs.

## Controlled first deployment and repeats

1. Complete the dedicated network/egress validation below before exposing the candidate.
2. Build/deploy this branch manually in Coolify with `STAGING_MIGRATION_MODE=apply` and both restricted DSNs. The new image migrates and validates before opening port3000. A failed migration means a failed deployment, not a healthy empty app.
3. Wait for `/health/ready` to return200 and the sanitized `staging_migration_complete` event.
4. Provision accounts once using the running **staging app** terminal:
   `node staging/admin.mjs provision /app/run/staging-accounts.json`
5. Transfer that file through a private administrator channel, restrict the downloaded file to its intended recipients, then delete the container copy. The command logs counts and the private path only. No default passwords are defined. Each of six roles receives a cryptographically random43-character password stored as bcrypt12 in PostgreSQL. Repeat provisioning creates only missing accounts and never resets an existing password; an existing output file causes a safe refusal.
6. Set `STAGING_MIGRATION_MODE=verify`, remove `MIGRATION_DATABASE_URL` from the normal app runtime, and manually redeploy. Future starts perform no DDL. For later approved schema changes, repeat the controlled apply deployment with the migrator secret, then remove it again.
7. Disable this application's proxy Basic Auth and visit `/staging/login` over HTTPS using an individually assigned review account. The application gate remains in effect on the website and every private API.
8. Inspect website, create/submit synthetic review tasks as employee, approve finance tasks as finance reviewer, check HR/catering area restrictions, and inspect audit access as auditor. A requester cannot approve their own task. Test logout and disabled-account denial.

Alternative release command, if a host operator already has the verified image and a private environment file available:

```sh
docker run --rm --network "$STAGING_NETWORK" --env-file "$PRIVATE_STAGING_ENV_FILE" "$VERIFIED_IMAGE" node staging/admin.mjs migrate
```

Only run against the dedicated staging network. The private env file includes application config plus migrator DSN; chmod600 and remove it after the release. No destructive reset, db:push, production data import or production connection is part of this procedure.

Credential recovery after losing the downloaded file requires a separately reviewed targeted staging-account reset; provisioning intentionally does not silently rotate accounts.

## Access gate, JWT, cookies and CORS

Proxy Basic Auth and API JWT Bearer both use the **Authorization** header. The readiness test demonstrates that a Basic gate rejects a Bearer header; stripping Basic before forwarding does not solve the proxy's initial requirement. Recommended gate: this application's own opaque server-side session cookie, plus an independent Bearer JWT on review APIs. An external SSO/forward-auth or IP/VPN gate using a separate session is also compatible. Do not encode two authorization schemes into one header.

The session cookie is `__Host-totag-codex-session`, Secure, HttpOnly, SameSite=Strict, Path=/, with **no Domain**. Session hashes, expiry and credential fingerprints are persisted. Password changes, account disable and logout invalidate sessions; authorization checks the current database role. The JWT uses HS256, a staging-specific issuer/audience/token_use, a session binding and at most900 seconds. The browser holds this JWT in memory, not persistent storage.

POST operations require the exact configured staging Origin. CORS permits only that origin; production and sibling hosts are denied. CSP restricts network, forms, scripts and assets to this staging origin (images may also use data URLs). Website links cannot navigate externally from the guarded SPA. HTTPS is mandatory; forwarded headers never select issuer, cookie security or trusted origins. The conservative login limiter uses the socket address, so users behind Coolify share its ten-attempt/15-minute budget.

## Shared-server network release hold

**Application DSN pinning is not a firewall. Actual shared-server isolation is unverified until a host administrator checks it.** An internal app/database network alone is insufficient if the app also shares a proxy network with production resources.

Required topology: dedicated internal network with only this app and totag-codex-db; database attached to no shared network and no published5432; staging app egress on **every attached interface** limited to its database address/port and required DNS, with established proxy responses permitted. No production volume, Docker socket, host networking, production secret or production database network attachment is allowed.

Read-only audit from the staging checkout:

```sh
bash scripts/codex/audit-staging-network.sh "$STAGING_APP_CONTAINER_ID" "$STAGING_DB_CONTAINER_ID"
```

Use exact verified container IDs. It inspects NetworkSettings only, never environment/Basic-auth labels, checks the private network and published ports, and returns a HOLD until host-level egress is independently verified. This script deliberately changes no shared firewall rules. A host administrator must implement a narrowly scoped policy for these staging containers, including their proxy-facing addresses, persist it across redeploy/IP changes, and verify with a **synthetic production stand-in** rather than probing production databases. If the shared Coolify proxy cannot support that reliably, use a dedicated staging server. No commands modifying shared server policy or other Coolify resources are authorized or executed here.

## Verification and limitations

`tests/staging/config.test.mjs` exercises missing/unsafe configuration without credentials. The isolated hosted readiness job builds the actual Dockerfile, initializes disposable PostgreSQL16, validates all83 tables, role separation, migration rollback/checksums/locking, random credential provisioning, real login/cookies/JWT/CSRF/CORS, review-task persistence and approvals, audit restrictions, provider quarantine and health behavior. It also tests the default image entrypoint, a stopped database, nonroot execution, a disposable unreachable production stand-in and invalid startup configuration.

The same branch retains the existing full-repository verification job. Its unresolved legacy TypeScript/security failures are not waived by a restricted staging pass. Actual Coolify environment values, live TLS/proxy behavior, database bootstrap and host network rules require the infrastructure session and have not been asserted from repository tests.

Local-host interruption: source drafts and the pre-staging recovery bundle remain in the original isolated checkout. Hosted publication advances from0c9990e without rewriting history. Do not reset or overwrite those unpublished local drafts when reconnecting; preserve their diff and reconcile with the remote branch before editing.

## Recovery and rollback

Do not roll back this candidate to the old legacy Docker startup: it imports provider initialization and unreviewed APIs. If first-deployment verification fails, stop **only** the Codex staging app, retain its database/volume and sanitized deployment logs, correct the branch, and redeploy. SQL migration failure is transactional; no schema reset is needed. There is no destructive down-migration. After a successful rehearsal, retain a private staging-only database backup before future migrations.

The first hosted readiness run (46452955307, source0818bb3) passed25 integration checks but exposed an unhandled PostgreSQL idle-pool error when the database container was stopped. That run correctly failed the final image smoke test. The correction handles idle connection loss without disclosing database errors and keeps liveness up while readiness returns503. Do not use that earlier source as the staging release candidate.
