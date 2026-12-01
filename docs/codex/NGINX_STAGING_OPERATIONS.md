# Existing staging operations after the recovery correction

Verified implementation: **68f33d0a43c2387de7dd8064ebd5dff41c2a599f**, exclusively on codex/enterprise-platform. [Completed rehearsal46561216382](https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46561216382) passed all10 real-host recovery checks, including exact Docker IP reassignment and automatic Compose replacement recovery. [Evidence](evidence/permit-recovery-68f33d0.json).

Management reported45d48a7 deployed and the recovery timer installed. This session did not inspect or change the VPS. Live rollout and account status remain to be confirmed by the procedure below; CI accounts and credentials are synthetic and are not live review credentials.

## One installation and one existing-application deployment

Use the **single host command block and exact Coolify steps** in [PERMIT_RECOVERY_CORRECTION.md](PERMIT_RECOVERY_CORRECTION.md#consolidated-installation-and-one-deployment). That is the current installation procedure. Do not reuse earlier direct-IP upstream instructions or repeat database, SSL, Basic Authentication, DNS or virtual-host setup.

The existing resource remains application jdgcokfvxgxdzfowwwelspet in TOTAG Enterprise Upgrade / codex-staging. It uses the same repository/branch, Raw Compose file, restricted application database role, PostgreSQL16 resource, port3000 and /health/ready. Runtime secrets and migration mode verify remain unchanged. Automatic deployment remains disabled.

## Actual architecture

Internet HTTPS -> existing host Nginx staging virtual host and Basic gate -> root-owned0660 Unix socket -> relay pinned to the selected application network namespace -> loopback3000 -> application -> existing PostgreSQL16 on totag-codex-staging-data.

The relay drops permanently to UID/GID1000 and has no effective capabilities before accepting traffic. Its parent directory is root-owned0755; the socket group is the detected Nginx worker group. No new TCP listeners, published ports, proxy/database containers or Docker networks are required on the VPS. An old relay cannot follow a recycled Docker IP into another container.

The application remains nonroot and cannot listen before its root-owned0644 isolation permit matches its namespace and host boot. The existing /app/isolation bind remains read-only. Recovery applies the namespace policy, verifies nonroot readiness, probes the relay as the actual Nginx UID/GID, checks routing/configuration and rechecks current-container identity after routing. Its private success receipt identifies the exact container/PID/start/restart snapshot, isolation generation, service invocation and verification time.

Nginx retains the existing TLS certificate, Basic verifier and HTTP301/ACME handling. Basic Authorization is verified by Nginx and stripped upstream; application JWT travels separately in X-Codex-Access-Token. The Secure/HttpOnly/SameSite=Strict host-only cookie remains mandatory. Exact staging Origin/CSRF validation, Referrer-Policy same-origin and external-integration quarantine remain enforced.

## Subsequent live verification

After the single corrected-image deployment, allow one timer cycle or run the existing service once for immediate verification:

```bash
sudo systemctl start totag-codex-recovery.service
sudo python3 /opt/totag-codex-staging/source/scripts/codex/refresh-staging-nginx.py
sudo cat /opt/totag-codex-staging/nginx/recovery.json
```

The audit command is read-only. Its current container ID must match the successful receipt. The receipt must report ready=true, routing=namespace-pinned-unix and nginxConfigVerified=true with the current snapshot/generation. A failed attempt exits nonzero and does not publish a new success receipt. Historical startup errors or an old Result=success are insufficient evidence for a replacement container. Do not print Docker environments, DSNs, JWT secrets, verifier contents or account credential files.

Verify the existing public gate and TLS without bypassing certificate validation:

```bash
curl --silent --show-error --output /dev/null --write-out '%{http_code}\n' https://totag-codex-staging.totaggroup.com/staging/login
curl --silent --show-error --output /dev/null --write-out '%{http_code} %{redirect_url}\n' http://totag-codex-staging.totaggroup.com/staging/login
read -r -p 'Existing Basic username: ' staging_basic_user
curl --fail --silent --show-error --user "$staging_basic_user" https://totag-codex-staging.totaggroup.com/health/ready
```

Expected results: unauthenticated HTTPS401; HTTP301 to the same staging HTTPS host; authenticated readiness200 with {"status":"ready"}. Curl prompts privately for the existing Basic password; do not put it in a command, variable assignment, source file or chat. Do not use verbose request logging or -k. The public gate remains required for health requests; Docker's internal health check requires no public Basic credentials.

## Six review accounts: inventory, missing-only provisioning and private delivery

After readiness and routing pass, use the existing approved wrapper:

```bash
sudo python3 /opt/totag-codex-staging/source/scripts/codex/review-staging-accounts.py --provision-missing
```

This first inventories all six exact usernames. It creates only missing accounts with random passwords/bcrypt hashes under the existing transaction/advisory-lock procedure. Existing passwords are never reset; roles are not changed and disabled accounts are not reactivated. Existing disabled/mismatched accounts abort for review. Omit --provision-missing for inventory only. No database initialization, migration or owner credential is involved.

| Username | Synthetic review access |
|---|---|
| review_staging_admin | All tasks and audit; approve another user's submitted task |
| review_finance_reviewer | Finance and own tasks; finance approval |
| review_hr_manager | HR and own tasks; HR approval |
| review_catering_manager | Catering and own tasks; catering approval |
| review_employee | Own tasks; create/submit; no approval or audit |
| review_auditor | All tasks and audit; read only |

New credentials are exported privately into /opt/totag-codex-staging/review-credentials/ (root0700 directory, root0600 files). The command reports the private filename, not its contents. Retrieve that file through the existing authorized administrative SFTP/SCP connection and import it into the reviewer's password manager. Transfer it privately, confirm receipt and then remove delivered plaintext copies. Preserve the container recovery copy until successful export/delivery is confirmed. Do not expose credentials through a public download route, terminal output, screenshots, chat or GitHub artifacts.

If all six accounts already exist, the wrapper makes no credential changes. Obtain their existing private provisioning file; password hashes cannot recover lost plaintext passwords. If that file is missing, record credential delivery as blocked and obtain explicit account-recovery authorization rather than silently resetting users. Never substitute CI fixture passwords. Keep Basic gate credentials separate from application role credentials.

For acceptance, open https://totag-codex-staging.totaggroup.com/staging/login, pass the existing Basic gate, then sign in with the selected role account. Verify employee create/submit, department-matched approval, department/row visibility and auditor read-only access. Full enterprise modules remain quarantined. The existing shared-proxy login throttle is10 attempts per15 minutes; avoid unnecessary retries or bypasses.

## Certificate renewal and scoped recovery

Keep the installed certificate lineage, renewal scheduler, ACME challenge exception and existing staging-only reload hook. Do not reissue SSL or recreate Nginx configuration. Read-only inspection may use certbot certificates and the existing renewal timer/configuration. Never print private keys or verifier files. A staging-lineage dry run is optional only after confirming its exact existing certificate name/authenticator; do not stop shared Nginx or alter shared renewal hooks.

Following another replacement or restart, the existing30-second timer should recover without manual chmod, firewall or IP edits. If it fails, inspect only the staging unit journal's phase/reason and the current receipt. Keep the route closed while repairing; do not revert to IP routing, disable isolation or run the application as root. Preserve the database/credentials and use the same application for any justified rollback. Do not restore global Nginx configuration or touch unrelated resources.

## Remaining blockers and scope

[Full verification46561216342](https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46561216342) still reports282 TypeScript diagnostics and static-security failures. Passing recovery does not establish enterprise or production release readiness. Live corrected-image installation, HTTPS/account verification and private credential delivery remain operational steps; none was performed during this documentation/evidence finalization. Production, DeepSeek and existing database credentials were not modified.
