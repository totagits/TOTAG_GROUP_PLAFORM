# Actual staging infrastructure milestone

Verified engineering source: **3b673ffda14c3e107e4e017118e439ebccdc07bc**. [Hosted readiness run46465101317](https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46465101317) passed24 unit/configuration tests,28 database/API checks and7 image/network checks. [Sanitized evidence](evidence/autonomous-staging-3b673ff.json).

The official GitHub connection, reconnected local Codex checkout, authenticated Coolify browser and existing Coolify host terminal were used. No new API token, SSH key or persistent privileged service was created. The unpublished local staging draft was preserved before synchronizing the existing branch; all original commits remain in history.

## Completed against the actual staging resource

- Confirmed PostgreSQL16.16, exact staging database identity and restricted app/migrator roles without superuser/CREATEDB/CREATEROLE/BYPASSRLS.
- Created an isolated deployment checkout under /opt/totag-codex-staging/source and pinned the verified source commit.
- Created a private0600 database backup and applied both immutable migrations through the existing local owner channel with SET LOCAL ROLE to the restricted migrator. Confirmed83 public enterprise tables and2 journal records. Repeated the controlled migration successfully with a second private backup.
- Confirmed the application role lacks the database CREATE privilege and cannot UPDATE audit events.
- Removed only the staging database from the shared23-member proxy network. Its sole current network is the dedicated internal totag-codex-staging-data; no database host port is published. Other resources were not disconnected or reconfigured.
- Configured APP_ENV, the exact database-host pin, verification-only application startup, the read-only isolation permit mount and a120-second health-check grace. Verified the existing Node mode, port, host, public URL, access-token lifetime and JWT-secret requirements without logging their secret values. No integration credential keys are present.
- Retained the existing temporary HTTP Basic Authentication gate. Updated the application to carry its independent JWT in X-Codex-Access-Token, leaving the proxy Authorization header intact. A real forwarding-proxy integration test passed.

## Remaining essential authentication step

The saved DATABASE_URL still authenticates as the database resource owner. The existing password for codex_staging_app is not available to the agent and cannot be recovered from PostgreSQL's password hash. Management must supply that existing role's DSN directly in the staging app's Coolify DATABASE_URL field, without sending it in chat. No role reset or new infrastructure authorization is required by this procedure.

After that one secure handoff, the agent will perform the manual Coolify deployment, run the reviewed namespace controller, provision generated review accounts and verify the public HTTPS URL. The app is currently stopped; live application readiness and actual app-namespace firewall enforcement have **not** been claimed as completed.

The namespace controller was tested on a disposable shared proxy network: database-only egress, IPv6 denial, same-bridge production-stand-in blocking, repeated policy replacement and container restart recovery passed. The startup permit is bound to the exact network namespace and host boot, and the app refuses to listen without it. Runtime grants and the internal database bridge supplement this control; they do not replace it.

Current operating reference: [one consolidated procedure](AUTONOMOUS_STAGING_OPERATIONS.md). The earlier runbook is marked historical. This is still a restricted synthetic review candidate. Existing enterprise-module TypeScript/static-security failures remain separate release gates; the production platform and DeepSeek implementation were not modified.
