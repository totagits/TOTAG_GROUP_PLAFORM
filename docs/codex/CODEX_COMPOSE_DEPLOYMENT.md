> Superseded for current operations by [host Nginx staging operations](NGINX_STAGING_OPERATIONS.md). Management has completed deployment960f9ac using host Nginx; do not apply the historical Traefik/Basic-label instructions below.

# Coolify4.7.10 Compose compatibility correction

This is a source/configuration correction only. Management performs the final Coolify configuration and manual deployment. No browser connection, live deployment, credential rotation, database migration or production/DeepSeek change is authorized by this runbook update.

## Confirmed defect and corrected transport

Management confirmed that Coolify4.7.10 rejects `--mount` in Custom Docker options, while its directory Persistent Storage UI does not expose a read-only setting. A directory mount created there therefore fails the controller's mandatory `RW=false` validation. The controller must continue rejecting that mount.

`docker-compose.codex-staging.yml` now owns the long-form bind mount with `read_only: true` and `bind.create_host_path: false`. It builds the existing Dockerfile runner, runs as node, drops Linux capabilities, and retains the mandatory namespace-bound startup permit. It defines one application service only: no PostgreSQL, proxy, Nginx, host ports or new database volumes. Both `coolify` and `totag-codex-staging-data` are external, existing networks.

## Preserve the same Coolify Application

Edit the **existing** Application in project **TOTAG Enterprise Upgrade**, environment **codex-staging**:

| Setting | Exact configuration |
|---|---|
| Application resource UUID | jdgcokfvxgxdzfowwwelspet; retain this resource |
| Repository / branch | totagits/TOTAG_GROUP_PLAFORM / codex/enterprise-platform |
| Build strategy | Docker Compose (Compose), not Dockerfile; the Compose service still builds Dockerfile |
| Base directory | / |
| Docker Compose location | /docker-compose.codex-staging.yml |
| Advanced > Docker compose > Compose deployment | **Raw (deploy file as-is)** |
| Custom Docker options | Remove the rejected `--mount` option; this correction requires no custom options |
| Persistent Storage | Remove only the app's duplicate mount targeting /app/isolation from this UI; never delete its host directory or any database volume |
| Compose project name | jdgcokfvxgxdzfowwwelspet (declared by the file); do not override it with a different project name |
| Public hostname | https://totag-codex-staging.totaggroup.com, port3000 |
| Networking | Use the file's external networks; do not add extra networks or host port mappings |
| Automatic / preview deployment | Remain disabled |
| Custom build/start commands | Leave empty; use Coolify's normal Compose build/start commands and the parsed file |

Raw mode is intentional: the file contains the complete staging-only Traefik HTTPS, HTTP-to-HTTPS redirect, port3000 and Basic Auth labels. Preserve the existing domain in Coolify's resource metadata, but do not add a second generated/unprotected router. Do not select the managed Compose path or combine another Compose file that adds routes, ports, services or a writable mount. The existing Coolify proxy remains the only proxy; no proxy container is created/reconfigured by this file. TLS uses its existing `https` entrypoint and `letsencrypt` resolver. If those names differ on the host, stop and review those specific staging labels before deploying; do not change the shared proxy.

## Existing variables and authentication

Retain the current values of **NODE_ENV, APP_ENV, PORT, HOST, PUBLIC_BASE_URL, ACCESS_TOKEN_TTL_SECONDS, DATABASE_URL, JWT_SECRET, STAGING_DATABASE_HOST and STAGING_MIGRATION_MODE**. The file requires them and passes them as runtime values only. Required known values remain production Node mode, codex-staging,3000,0.0.0.0, the staging HTTPS URL, and migration mode **verify**. Reuse the configured `codex_staging_app` DSN; do not enter an owner or migrator DSN. Do not regenerate any password or rerun database initialization.

Before switching the build strategy, privately retain the existing Basic Auth label value from this application's generated Container labels or its existing stopped container:

| Coolify variable to add to this same Application | Existing value to reuse |
|---|---|
| CODEX_STAGING_BASIC_AUTH_USERS | Existing username:bcrypt-hash value from this staging app's `traefik.http.middlewares.*.basicauth.users` label |

Set this variable **literal**, available at runtime in Coolify, and not available at build time. This makes it available for Compose interpolation; the Compose environment allowlist does not pass the verifier into the application process. Keep log-value redaction enabled. The Basic Auth variable contains the original htpasswd verifier, never the plaintext password. Reuse it byte-for-byte with ordinary single `$` characters: do not generate a new credential and do not manually double its dollars. Compose output serialization can display `$$` for re-parsing; the executed CI test compares the actual container label with the original synthetic verifier. In a private `.env` file used by an operator, quote the whole value with single quotes. Do not print rendered `docker compose config`, environment dumps, Basic Auth labels or inspect output into chat/logs; use `config --quiet` for validation.

The verifier is required: a missing Basic Auth verifier stops Compose configuration rather than launching an unprotected router. Raw-mode routing preserves the same Basic Auth gate and domain, independent of the standard-app Authentication dropdown. The application JWT travels in `X-Codex-Access-Token`; the Basic middleware may strip Authorization after checking it. Secure HttpOnly host-only application sessions, exact-origin CORS and JWT session binding remain mandatory.

## Preflight and management's manual release

1. Retain the existing database, credentials, backups and83 tables. The network `totag-codex-staging-data` must already be internal with the existing DB attached, and `coolify` must already exist. Neither external network is created by Compose. The controller still rejects an unexpected private-network member.
2. Retain administrator-owned `/opt/totag-codex-staging/isolation`, mode0755, and its contents. Do not use the writable UI mount. Compose does not request automatic host-path creation. Coolify may prepare bind directories in Raw mode, so independently verify this existing directory before deployment; the missing/stale permit still keeps startup closed.
3. Reload the Compose definition in the **same** Application and verify its rendered/deployable configuration privately: one codex-app service; no ports; the exact bind source/target and read_only=true; both external networks; port3000 readiness; the existing Basic Auth verifier and application UUID labels. The long-form bind must survive Coolify parsing unchanged. Do not deploy if these conditions are absent.
4. Manually deploy the reviewed branch when management is ready. The definition uses the image's default command and `/health/ready` health check: interval15s, timeout5s, retries3, start period120s. For Compose, use the file's health check rather than a dashboard override. An unpermitted container stays closed while the controller is applied.
5. From the isolated, reviewed staging checkout, run the existing controller against only the staging resource immediately after starting the manual deployment, while the image build is in progress; do not wait for a healthy status first. The600-second discovery window covers the build, while the app itself still requires a permit within its120-second startup window:

   `python3 scripts/codex/isolate-staging.py --apply --wait-seconds 600`

   No schema or credential setup command is part of this compatibility correction. Do not use `--ci` on the real host. The controller chooses the running container by the original application UUID plus exact Compose project/service/resource labels. Container names may be generated by Coolify. A wrong project/service/application binding or multiple claimants aborts before any network mutation. It rechecks the read-only mount, nonroot image, restricted DSN and absence of host ports before installing namespace-only egress policy and writing the permit.
6. Check `docker compose ps` privately or Coolify's status; verify healthy state and HTTP200 from `http://127.0.0.1:3000/health/ready` inside the selected app. Verify HTTPS without credentials returns the existing Basic challenge, then complete the existing gate and sign in with a review account. Confirm the synthetic workflow saves and that proxy Basic Auth and the independent JWT operate together. Do not publish port3000 to perform a health test.
7. If review accounts are still absent, use the existing staging administration command inside the identified app only: `node staging/admin.mjs provision /app/run/staging-accounts.json`. It generates six role accounts, writes credentials to a0600 private file, and does not reset existing users. Transfer the file privately for acceptance testing; never commit or log it.

## Recovery and tests

A failed identity/mount/isolation check is an intentional deployment failure, not a reason to allow RW mounts or bypass the permit. Retain the database and backups, stop only the staging app if required, correct the configuration and retry the reviewed controller. Restart/recreation changes the namespace; apply the controller again before accepting traffic. Do not remove the database, run Compose down with volumes, rotate credentials or fall back to legacy startup.

Local tests run the actual Compose configuration parser with synthetic values and test controller selection/rejection without Docker mutations. The hosted readiness workflow creates the real application from this Compose file on a disposable runner, reusing its existing test PostgreSQL16 container. Only the test image tag and host permit-directory path are overridden. It verifies actual Compose identity labels, actual runtime bcrypt preservation, read-only enforcement even as container root, missing-permit closure, valid-permit readiness200, cross-container egress rejection, restart recovery and stopped-database readiness503. The existing forwarding-proxy JWT test removes Authorization after Basic verification, matching the declared middleware.

The local Docker engine is not required for parser/identity tests; engine-level evidence comes from the isolated CI runner. CI is a synthetic rehearsal, not a deployment to Coolify. Live acceptance remains management's manual step. Legacy enterprise TypeScript/static-security failures remain independent release gates.

The pinned Coolify4.7.10 Raw parser appends list-form labels and identifies Raw resources using coolify.applicationUuid. The file therefore uses **list-form labels** and binds that UUID explicitly; no numeric application ID variable is needed. Raw startup preserves the declared project name. Source review: https://github.com/coollabsio/coolify/blob/v4.7.10/app/Models/Application.php and https://github.com/coollabsio/coolify/blob/v4.7.10/app/Jobs/ApplicationDeploymentJob.php .

References: https://coolify.io/docs/applications/builds/docker-compose ; https://coolify.io/docs/core/networking/proxy/traefik/basic-auth ; https://docs.docker.com/reference/compose-file/services/
