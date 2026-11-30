# Autonomous staging operations

Scope: only the existing Codex app `jdgcokfvxgxdzfowwwelspet`, database `siseonjcvhosevcj6zn89gze`, branch `codex/enterprise-platform`, and https://totag-codex-staging.totaggroup.com. The host's other resources, global firewall policy, production, DNS and DeepSeek are outside this procedure.

## Verified infrastructure observations

The authenticated Coolify browser and its existing host terminal are available. The database is PostgreSQL16.16, has no application tables yet, and both restricted roles exist without superuser/CREATEDB/CREATEROLE/BYPASSRLS. The saved app DSN still uses the resource owner, rather than `codex_staging_app`. The existing JWT secret passes the staging minimum-length/placeholder checks. No credential values are included in these observations.

The database was found on the shared noninternal `coolify` network with23 members. A private port alone does not provide the required isolation. The controller below moves only this staging database to a dedicated internal network and filters outbound traffic in only the staging app's network namespace, including its proxy-facing interface.

## Minimal management intervention

The existing `codex_staging_app` password must be entered once into this app's **DATABASE_URL** in Coolify, using its private hostname and `totag_codex_staging` database. Keep it runtime-only and literal. Do not send passwords in chat. No additional API token, SSH key, owner DSN or migrator password is needed: migration uses the already-authorized local database maintenance channel with `SET LOCAL ROLE codex_staging_migrator`.

The agent owns the following engineering steps. These are an operator reference, not a request for management to run routine commands.

## Controlled release sequence

1. Use a separate checkout beneath `/opt/totag-codex-staging/source`. Fetch only the independent branch and pin the full source SHA verified by the staging readiness workflow. Refuse a source mismatch; preserve existing checkout changes instead of resetting them.
2. Run `python3 scripts/codex/migrate-staging-container.py --apply --expected-commit VERIFIED_SHA`. This validates the exact database resource and PostgreSQL16, creates a private0600 backup beneath `/opt/totag-codex-staging/backups`, sets the restricted migration role, validates the immutable SHA256 migration journal, and applies pending SQL and grants in one transaction with an advisory lock. It never reads or changes a role password. Repeats are safe; errors exit nonzero without exposing SQL parameters or connection strings. Never automatically restore/drop schemas on a failure.
3. Keep `APP_ENV=codex-staging`, the exact private `STAGING_DATABASE_HOST`, `STAGING_MIGRATION_MODE=verify`, port3000, production Node mode and the configured HTTPS base URL. Remove any migrator/owner/provider credentials from the normal app runtime. `MIGRATION_DATABASE_URL` is unnecessary with the local maintenance release channel. Keep automatic deployments disabled.
4. Create administrator-owned `/opt/totag-codex-staging/isolation` with0755 permissions. In this app's **Custom Docker options**, add `--mount type=bind,src=/opt/totag-codex-staging/isolation,dst=/app/isolation,readonly`. Retain existing options; do not add a Docker socket, privileged mode or host networking. Keep the temporary proxy Basic Authentication enabled.
5. Keep the health check HTTP GET `/health/ready`, localhost:3000, expected200; use a120-second initial grace for the isolation handshake. Start the deployment manually in Coolify, then run `python3 scripts/codex/isolate-staging.py --apply --wait-seconds 120` in the reviewed source checkout. The script selects only the expected app name, validates environment/image/user/mount identity, and refuses unexpected networks or containers. It creates only `totag-codex-staging-data`, attaches the two staging resources, disconnects only the staging DB from `coolify`, and installs IPv4/IPv6 egress rules inside only the app's network namespace. It never runs host-global iptables mutations. New rule chains are populated before activation; replacing a policy does not temporarily open egress.
6. The permitted outbound traffic is the staging database on5432, embedded Docker DNS, local health checks, and replies to incoming established connections. All other outbound connections are rejected, including a production stand-in on the same proxy network. The controller writes a nonsensitive read-only permit bound to the actual network namespace and host boot. The image refuses to open its listener before that permit is valid. Container restart/reboot cannot silently reuse a stale permit; repeat the controller after each manual rollout/restart. This is deliberate fail-closed recovery, not automatic deployment.
7. Verify readiness and process identity, then run `node staging/admin.mjs provision /app/run/staging-accounts.json` in only the staging app container. Credentials are random, bcrypt-hashed and written to a0600 private file; the command logs counts and path only. Transfer to management privately for acceptance testing and remove the temporary container copy. Repeating provisioning never resets existing account passwords or overwrites an existing file.
8. Open `/staging/login` over HTTPS, complete the existing Basic gate, and test the assigned role accounts. The review UI sends its JWT in `X-Codex-Access-Token`, preserving the proxy's standard Authorization header. The app also requires the host-only secure session cookie. Ambiguous simultaneous Bearer/custom token headers are rejected. No proxy authentication weakening is necessary.

## Recovery

If migration fails, retain the backup and sanitized event, inspect the journal, fix the branch and retry the same controlled command. If isolation or readiness fails, stop only the Codex app and retain its database/volume. Never fall back to the old legacy startup. After a host reboot or app recreation, rerun the namespace controller before restoring routing. No persistent root service or broader infrastructure credential is installed by this work.

## Verification boundary

The hosted readiness workflow rehearses both migration channels on disposable PostgreSQL16, repeated application, checksum tampering, the actual image, Basic-proxy forwarding with an independent JWT, namespace-bound permits, same-bridge production-stand-in blocking and restart recovery. Actual live deployment results are recorded separately after execution; authored scripts alone are not deployment evidence. The restricted review workspace does not represent completed enterprise HR/finance/catering modules. Full-repository legacy failures remain visible.
