# Permanent correction: permit permissions and container replacement

Verified implementation: **68f33d0a43c2387de7dd8064ebd5dff41c2a599f** on codex/enterprise-platform. [Existing rehearsal46561216382](https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46561216382) completed successfully. No new test run or live deployment was performed during finalization.

This procedure updates only the already installed Codex staging recovery. It supersedes the earlier direct-IP recovery. Database roles/credentials, SSL, existing Nginx virtual hosts, Basic Authentication, application UUID, Compose mounts and port3000 remain in place. Do not repeat their setup. [Current operations and account delivery](NGINX_STAGING_OPERATIONS.md) follows this correction.

## Confirmed permission defect

The installed unit uses UMask0077. Python's os.open(...,0644) applies that mask, creating0600. O_TRUNC on an existing permit.new also preserves that file's old mode; a later atomic rename preserves the unreadable mode. Merely requesting0644 or manually chmodding the current permit cannot permanently fix the next replacement. Earlier CI used the caller's ordinary umask and did not reproduce this root-owned0600 condition.

The corrected writer creates an exclusive, unpredictable temporary inode with O_NOFOLLOW, writes complete JSON, explicitly fchown(0,0)/fchmod(0644), fsyncs it, atomically replaces permit.json and fsyncs the directory. Trusted host ancestors are validated; the root-owned isolation directory is explicitly0755. The old permit's permissions and leftover legacy temporary files cannot affect the new inode. Root:root0644 exposes only non-secret namespace/boot/database-address metadata. It grants no write permission to UID/GID1000. The existing read-only bind additionally prevents writes, renames and unlinking, even from container root.

Application validation rejects symlinks, nonroot-owned/writable permits, incorrect namespace/host boot/container generation and missing/unreadable files. Startup emits a safe permitCode (including PERMIT_NOT_READABLE), and never opens its listener before validation. Readiness rechecks isolation on each request and returns503 if the permit becomes unreadable or stale. Ready200 retains its existing JSON body and adds X-Codex-Isolation-Generation for current-instance verification.

## Namespace-pinned upstream decision

An IP address is not a container identity. Rechecking Docker labels once every30 seconds cannot prevent routing to another container if Docker recycles that address between checks. Recovery therefore writes a private Unix socket into the existing named Nginx upstream instead of a TCP address. No virtual-host or certificate changes are needed: the existing proxy_pass http://totag_codex_staging supports a Unix upstream transparently.

The root-bootstrapped relay opens the selected network namespace, validates container ID/PID/StartedAt/RestartCount and its permit, binds a root-owned0660 socket for the detected nonroot Nginx worker group, enters that pinned namespace and permanently drops to UID/GID1000 with no supplementary groups. Only then does it accept requests and forward raw HTTP to127.0.0.1:3000 inside that namespace. The host directory remains root-owned0755. The application cannot mount, modify or forge the host relay socket or its private0600 state. There are no new TCP listeners, published ports, database/proxy containers, network attachments or integration credentials.

An old relay retains its original namespace when Docker deletes the container. Its loopback cannot turn into an unrelated container's loopback after IP reassignment. Until a new validated route is installed, it fails closed. Obsolete staging relay units are stopped after the new route passes verification. The unavailable route is also a nonexistent private Unix socket, with no fallback to a host TCP port.

The isolation controller pins its namespace descriptor across firewall commands as well. It revalidates the container after applying policy before publishing its permit, avoiding PID reuse as a namespace-selection shortcut. The dedicated internal PostgreSQL network and existing database-only egress rules remain mandatory.

## Accurate recovery success

Success requires applied isolation for the selected full container ID, correct root:root0644 permit, actual UID/GID1000 readability, application readiness with its expected generation, readiness through the private relay as the actual Nginx worker UID/GID, the existing staging HTTPS/Basic virtual-host binding, Nginx configuration validation and a new worker generation when the upstream changes. A privileged root socket probe cannot substitute for worker access. After routing, the controller probes readiness again and rechecks container ID/PID/start time/restart count and permit generation. Any mismatch aborts and closes the upstream.

The controller removes the previous success receipt before an attempt. It publishes /opt/totag-codex-staging/nginx/recovery.json (root0600) only after all checks pass, recording the exact container snapshot/generation, systemd invocation ID and verification timestamp. Failure leaves no new success receipt and exits nonzero, with a safe phase/reason in the journal. A later successful attempt after an earlier startup failure can be legitimate; historical staging_startup_failed lines alone cannot determine whether the old controller's later success was genuine. Use the new receipt's exact identity, restart snapshot and current service invocation instead of treating an earlier systemd Result=success as proof for a replacement container.

The service sandbox also needs a precise compatibility correction: Nginx -t/-T opens its existing PID file O_RDWR even though test mode does not rewrite its contents (upstream source: https://github.com/nginx/nginx/blob/release-1.24.0/src/core/ngx_cycle.c, ngx_create_pidfile). ProtectSystem=strict otherwise blocks that check. The installer discovers the existing PID path, confirms its contents against systemd's active Nginx MainPID and grants that exact root-owned file in a drop-in for the staging recovery unit. It does not make /run writable or change Nginx's PID/configuration. Relay runtime has zero effective capabilities, bounded tasks/memory/descriptors and core dumps disabled.

Shared Nginx configuration is inspected internally and never printed. Live Basic passwords are not needed for internal socket/readiness validation. CI separately verifies the actual HTTPS route using generated synthetic Basic credentials. The controller does not bypass public Basic authentication or expose a new public health exception.

## Consolidated installation and one deployment

Use the existing root-owned /opt/totag-codex-staging/source checkout and its existing GitHub access. This single host block checks for local work before stopping anything, fetches only the authorized branch, verifies ancestry and installs the exact tested source. A dirty checkout aborts; preserve those changes rather than resetting or cleaning them. Non-secret source files/directories must remain readable/traversable by the Nginx worker (normally0644/0755); private credential files remain0600.

```bash
sudo bash -s <<'BASH'
set -euo pipefail
umask 022
checkout=/opt/totag-codex-staging/source
test -z "$(git -C "$checkout" status --porcelain)" || { echo 'Existing source has local changes; preserved, installation stopped.' >&2; exit 1; }
git -C "$checkout" fetch origin codex/enterprise-platform
git -C "$checkout" merge-base --is-ancestor 68f33d0a43c2387de7dd8064ebd5dff41c2a599f FETCH_HEAD
systemctl stop totag-codex-recovery.timer totag-codex-recovery.service
git -C "$checkout" switch --detach 68f33d0a43c2387de7dd8064ebd5dff41c2a599f
bash "$checkout/scripts/codex/install-staging-recovery.sh" --install-only
systemctl start totag-codex-recovery.timer
BASH
```

The installer updates only the existing Codex recovery service/timer and its new staging-only relay template. It closes the old IP route before a container replacement can recycle it. Install-only reports installation, not successful application recovery. While an older image is running, recovery may correctly fail because that image lacks the required generation-aware readiness check.

Then perform exactly one manual deployment through the **same existing Coolify application**:

1. Open project TOTAG Enterprise Upgrade, environment codex-staging, application totag-codex-staging, UUID jdgcokfvxgxdzfowwwelspet.
2. Confirm repository totagits/TOTAG_GROUP_PLAFORM, branch codex/enterprise-platform and the existing Raw Compose file /docker-compose.codex-staging.yml. Preserve all runtime variables/credentials, migration mode verify, private database/network, port3000, /health/ready, read-only isolation mount and disabled automatic deployment.
3. Use the existing Deploy/Redeploy action once to build the updated image. Restarting the old image alone cannot supply the corrected readiness implementation. Where Coolify exposes a commit selector, select68f33d0a43c2387de7dd8064ebd5dff41c2a599f. Otherwise deploy the current branch head and confirm its only changes after that verified source are the final documentation/evidence files.
4. Let the existing30-second timer establish the new permit, namespace relay and upstream automatically. Confirm the deployment log's source SHA and use the subsequent live-verification procedure. Do not add another application, database, domain, proxy, migration command or deployment hook.

The matching application image and host scripts must both be updated; running the old image cannot satisfy the new readiness contract. A short maintenance502 interval is expected while the old IP route is closed and the replacement awaits isolation. SSL, Basic Authentication and existing Nginx virtual-host configuration remain untouched.

For immediate verification after that one deployment, the sole optional command is:

```bash
sudo systemctl start totag-codex-recovery.service
```

Exit0 now means the current snapshot, isolation, relay readiness and configured Nginx route were verified after routing. The timer remains at the existing30-second interval. The service timeout is180 seconds; readiness waiting is bounded and failures are reported, not masked. Do not chmod a permit manually as the permanent repair, weaken its mount, run the app as root or remove readiness checks.

If the new image cannot be deployed, keep the route closed and preserve the database/credentials. Reverting only the host helper to IP routing restores the unsafe address-reuse behavior and is not an acceptable fallback. Investigate only the staging unit's journal/phase and exact receipt. Do not restore global Nginx configuration or touch other hosted applications.

## Regression evidence boundary

The new rehearsal uses actual Linux root ownership, UID/GID1000, UMask0077, read-only Docker mounts, real systemd units and the unchanged30-second timer, real host Nginx TLS/Basic routing and real Compose removal/replacement. It deliberately assigns the old application IP to a fake-ready unrelated HTTP container and confirms that the previous route cannot reach it; unexpected network membership is rejected. It also tests unreadable/stale permits, restarts, current-generation receipts and readiness failures with an unavailable disposable PostgreSQL16 database.

The existing [successful run46561216382](https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46561216382), job142348873058, verifies source68f33d0. [Machine-readable evidence](evidence/permit-recovery-68f33d0.json) records all10 host-recovery checks passing, including:

- Exact old Docker IP assigned to an unrelated fake-ready HTTP container; the old upstream did not reach it.
- Unexpected private-network membership rejected with nonzero service exit and no stale success receipt.
- Actual Compose removal/replacement recovered by the installed timer alone, with HTTPS matching the new full container identity.
- Unreadable root0600 and stale namespace/boot permits rejected; restart/timer recovery restored root0644 access for UID/GID1000 without write/replace rights.
- An unavailable disposable database prevented success and closed the route; its restoration triggered automatic recovery without initialization or credential changes.

The same run also passed29 Node configuration checks,28 ordinary Python checks, four separately executed Linux-root permission checks, the real Chromium/Nginx regression,30 PostgreSQL/API checks and12 image/isolation checks. These results were retrieved from the completed rehearsal; passed checks were not rerun during finalization.

[Independent verification46561216342](https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46561216342) preserves the existing enterprise blockers:282 TypeScript diagnostics and static-security enforcement failures. Seven engineering and75 behavioral-security tests, both builds and database migration/recovery passed. [Exact evidence](evidence/full-verification-permit-68f33d0.json). Staging recovery verification does not waive enterprise release gates.

No live installation, redeployment, credential rotation or account provisioning was performed by this finalization session. The subsequent live-verification and missing-only account procedure is in [NGINX_STAGING_OPERATIONS.md](NGINX_STAGING_OPERATIONS.md).
