# Existing staging: host Nginx operations

This supersedes the Traefik instructions in CODEX_COMPOSE_DEPLOYMENT.md. Management reports commit960f9ac healthy, isolation applied, readiness200, host Nginx TLS/Basic401/HTTPS301 and certificate verification0. These are management observations; this work session has no authenticated VPS connection and has not repeated the deployment. No database setup, credential rotation or production change is required.

## Origin correction

The application emitted `Referrer-Policy: no-referrer` on its native login/logout forms. Fetch Standard §3.2 explicitly serializes the Origin of a non-CORS POST as `null` under that policy, including a same-origin native form submission. The strict origin guard then returns403 `Origin denied`. Change only that response policy to `same-origin`. Retain exact PUBLIC_BASE_URL, strict cookie, CSP, and origin/CSRF guards. Opaque/null, absent-on-POST, foreign and production origins remain denied. Do not synthesize Origin from Host, X-Forwarded-Host, scheme or configured URL.

Reference: https://fetch.spec.whatwg.org/#origin-header . A disposable Chromium/Nginx regression first reproduces the old policy403 and then exercises native login with the corrected policy, Secure host cookie, Basic authentication and JWT. It never uses live credentials. This source defect explains the reported symptom; actual live request headers and any additional Nginx response-header overrides still require inspection.

## Architecture and exact integration

Internet -> existing host Nginx HTTPS staging virtual host -> staging application port3000 on `totag-codex-staging-data` -> existing PostgreSQL16 on that same dedicated internal network. Only the app and staging database may belong to this network. There are no published host ports, new proxy/database containers or Traefik routes. The app may retain its existing `coolify` attachment; egress is blocked inside its own namespace even there. Database access uses the existing restricted application role. Migration mode stays `verify`.

Keep the current staging certificate paths, HTTP301 and ACME challenge handling, Basic verifier file, and TLS listeners. Do not reissue a certificate or copy the verifier into Compose labels. Compose now retains identity labels only. Keep Coolify application UUID jdgcokfvxgxdzfowwwelspet, Raw Compose file docker-compose.codex-staging.yml, existing runtime variables/networks and manual deployment policy. Automatic deployment stays disabled.

The origin-policy defect demonstrates why one application-image rollout is needed after verification. Use the existing Coolify application's manual deployment control on codex/enterprise-platform; do not create another application or database. Confirm the selected source includes verified implementation d0b3f6a60336bce7fbdc8988af11b95599a749ab (later evidence-only commits have the same runtime). Update the separate existing host source checkout for recovery scripts only after confirming it has no local modifications:

```bash
test -z "$(sudo git -C /opt/totag-codex-staging/source status --porcelain)" || exit 1
sudo git -C /opt/totag-codex-staging/source fetch origin codex/enterprise-platform
sudo git -C /opt/totag-codex-staging/source switch --detach d0b3f6a60336bce7fbdc8988af11b95599a749ab
```

If the clean-tree check fails, preserve those changes and stop this checkout update; never reset/clean them. This operation does not deploy an image or modify database credentials. Apply the following staging-only Nginx integration once, then the reconciliation timer handles subsequent namespace/IP changes.

Once, in the existing staging Nginx configuration only, define this upstream at http context (outside server):

```nginx
upstream totag_codex_staging {
    include /opt/totag-codex-staging/nginx/upstream.conf;
    keepalive 8;
}
```

Inside its existing HTTPS `location /`, replace the old proxy_pass/proxy headers with:

```nginx
include /opt/totag-codex-staging/source/scripts/codex/nginx/staging-location.conf;
```

Preserve existing auth_basic and auth_basic_user_file at server/location context; if they were within the old location, retain them there. Do not add an auth_basic-off health exception to the public virtual host. Docker readiness remains internal. Remove any staging-only `add_header Referrer-Policy no-referrer` or proxy_hide_header that overrides the application's corrected policy; do not change other virtual hosts. The include preserves Origin byte-for-byte, strips verified Basic Authorization before forwarding, and forwards X-Codex-Access-Token unchanged. JWT stays in browser memory; Secure/HttpOnly/SameSite=Strict host-only session cookie remains mandatory. No CORS wildcard, trust-proxy expansion or parent-domain cookie is introduced.

Initialize the single managed include closed, then test Nginx **before** its first reload:

```bash
sudo install -d -o root -g root -m 0755 /opt/totag-codex-staging/nginx
printf '%s\n' 'server 127.0.0.1:9; # Codex staging unavailable' | sudo tee /opt/totag-codex-staging/nginx/upstream.conf >/dev/null
sudo chmod 0644 /opt/totag-codex-staging/nginx/upstream.conf
sudo nginx -t
sudo python3 /opt/totag-codex-staging/source/scripts/codex/refresh-staging-nginx.py --apply
```

Perform the include integration during the justified origin-fix rollout; do not initialize a closed include over an already installed working one. The existing source directory and scripts must be root-owned, with no group/world write permissions or symlink ancestors. This is verified, not silently repaired. `--apply` uses the existing isolation controller, waits for ready, rechecks container identity/PID/IP, writes only this upstream include atomically, tests Nginx and reloads. Syntax/reload errors restore the previous include. Any recovery failure attempts to put the upstream into the closed state; if global Nginx validation/reload itself fails, service remains failed and requires operator inspection rather than claiming recovery.

The private-network IP is deliberately selected instead of the shared coolify bridge IP: a stale address must not route to another hosted application on a shared bridge. Unexpected private-network members, multiple app candidates, wrong labels, writable permit mount, wrong database role and published ports are refused. No source-supplied shell arguments or arbitrary container names are accepted.

Install the reviewed reconciliation timer after the one-time integration:

```bash
sudo install -m 0644 /opt/totag-codex-staging/source/scripts/codex/nginx/totag-codex-recovery.service /etc/systemd/system/totag-codex-recovery.service
sudo install -m 0644 /opt/totag-codex-staging/source/scripts/codex/nginx/totag-codex-recovery.timer /etc/systemd/system/totag-codex-recovery.timer
sudo systemctl daemon-reload
sudo systemctl enable --now totag-codex-recovery.timer
```

It reconciles every30 seconds after the previous run, never builds, redeploys or migrates. A changed namespace gets isolation before startup's120-second wait expires under normal scheduling. Unchanged upstream content does not trigger an Nginx reload. A container replacement during reconciliation is rejected and retried on the next timer tick. A short502 window on restart is expected; there is no fallback to an unvalidated container. An administrator with host Docker access remains trusted. Persistently failed services, exhausted host resources and an invalid unrelated Nginx configuration require operator repair. Do not weaken isolation to remove the502.

## Review accounts and private delivery

After the corrected image is deliberately deployed, one host command inventories the exact six usernames and provisions only absent ones, using existing app credentials:

```bash
sudo python3 /opt/totag-codex-staging/source/scripts/codex/review-staging-accounts.py --provision-missing
```

Omit the flag for inventory only. This calls the restricted app's admin command and reports username, expected role, presence, active and role-match booleans. It does not initialize/migrate, reset passwords, reactivate accounts or alter roles. A disabled/mismatched existing account aborts. Provisioning remains transaction/advisory-lock protected and generates random passwords, bcrypt hashes and0600 credential files with exclusive creation. A new private export goes into `/opt/totag-codex-staging/review-credentials/` (root0700, files root0600); container copy remains a recovery copy until delivery. Do not restart or remove that container if export fails. Existing usernames are skipped and their credentials are not regenerated.

For accounts already present, retrieve their **existing** private provisioning file through an authenticated administrative SFTP/SCP connection. The passwords cannot be reconstructed from database hashes. If their private file has been lost, record credential delivery as blocked and request explicit account-recovery authorization; do not reset them automatically. Do not display file contents in a terminal, chat, screenshots, GitHub, web-accessible path or CI artifacts. Transfer only to the named reviewer via encrypted SFTP, import into their password manager and remove delivered plaintext copies after receipt is confirmed. Keep Basic gate credentials separate from application role passwords. No public credential-download endpoint is provided.

| Username | Review access |
|---|---|
| review_staging_admin | All synthetic tasks and audit; approve another user's submitted task |
| review_finance_reviewer | Finance and own tasks; finance approval, no audit |
| review_hr_manager | HR and own tasks; HR approval, no audit |
| review_catering_manager | Catering and own tasks; catering approval, no audit |
| review_employee | Own tasks; create and submit; no approval/audit |
| review_auditor | All tasks and audit, read only |

The dashboard filters manager area controls and approval buttons to these rules. The server independently enforces them. These are synthetic review workflows, not completed finance, HR or catering ERP modules.

## Certificate renewal, verification and recovery

Keep the installed Let's Encrypt lineage and its existing renewal mechanism. Read-only checks: `sudo certbot certificates`, `systemctl list-timers --all | grep -E 'certbot|letsencrypt'`, and the existing staging renewal configuration's authenticator/challenge path. Do not print private keys, Basic verifier contents or full Nginx configuration containing unrelated applications. Confirm the existing HTTP ACME exception is preserved ahead of the301 and does not expose protected application routes. Do not change a shared renewal command or hook without checking its other certificate lineages.

If a staging-only deploy hook is needed, its complete action is `nginx -t && systemctl reload nginx`; preserve other certificate hooks. A lineage-scoped dry run is `sudo certbot renew --cert-name totag-codex-staging.totaggroup.com --dry-run` **only after confirming that exact lineage name and authenticator**. This makes an external ACME test request and is not run automatically by our scripts. Do not use standalone renewal if it would stop host Nginx. A failed renewal preserves the current certificate and requires investigation; never replace TLS with plaintext access.

Following a failed app rollout: leave database and credentials intact, restore the last verified staging image through the same existing application, then run the recovery helper. Database migrations are not part of this procedure. Disable only the staging reconciliation timer if it needs repair. Restore only the staging virtual-host/include backup, run nginx -t, then reload; never restore global hosting config wholesale. Check internal readiness, HTTPS301, unauthenticated401, certificate verification and native login with privately held review credentials. Public HTTPS checks require Basic; avoid password/token command-line arguments and use a private curl config or password prompt. Readiness200 alone does not prove role or payment correctness.

## Outstanding release gates

Full enterprise modules remain quarantined. The last full-repository verification reports282 TypeScript diagnostics and static security findings; passing staging tests does not waive them. Full tenant authorization, durable production sessions/MFA/recovery, worker backdoor rehabilitation, payment adapters, enterprise module acceptance and production release remain separate gates. Login throttling currently shares a conservative10 attempts/15-minute budget behind the reverse proxy; do not trust arbitrary forwarded client addresses to bypass it. Actual live account presence, reviewer credential delivery, certificate timer/hook state, corrected-image deployment and installed recovery timer must be recorded from authenticated infrastructure evidence. None is inferred from a CI fixture.
