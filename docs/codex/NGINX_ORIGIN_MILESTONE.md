# Native login origin correction and host Nginx recovery

Verified implementation: `d0b3f6a60336bce7fbdc8988af11b95599a749ab`, exclusively on codex/enterprise-platform. Previous960f9ac and the originalee67867 assessment remain ancestors. No live deployment, live database initialization or password rotation, DNS/certificate change or production/DeepSeek operation was performed during this milestone. Recovery bundles preserve the complete independent development history.

The native-form Origin rejection is reproduced in Chromium: no-referrer makes the POST Origin null and the unchanged CSRF guard returns403. Referrer-Policy same-origin restores the exact native-form origin without accepting null, missing or foreign POST origins. This fixes a demonstrated application defect; authenticated inspection of the VPS's current request headers and header overrides remains pending.

| Authorized work | Repository result | Live result |
|---|---|---|
| Origin/CSRF correction | Real Nginx + Chromium reproduces old403 and passes corrected login | Corrected image not deployed in this session |
| Basic + JWT | Real Nginx gate, stripped Basic header, separate JWT header and secure cookie pass | Existing Basic verifier preserved; live authenticated login pending |
| Six accounts | Read-only inventory and missing-only provisioning/export tooling; existing passwords/roles not reset | Presence unverified; no new live users claimed |
| Credential delivery | Root0700 escrow/0600 files; authenticated SFTP/SCP procedure, no web download | Existing private credential file not retrieved |
| Role workspaces/workflows | Six Chromium role views; PostgreSQL area, row-visibility, audit and approval checks | Live acceptance pending; full ERP modules quarantined |
| Restart/deployment recovery | Scoped identity validation, isolation, readiness, atomic private-network upstream update, nginx-t/rollback and30-second timer | Timer/include installation pending |
| Architecture/certificate recovery | Actual host-Nginx runbook, existing ACME lineage preservation and staged rollback | Certificate/hook state reported by management, not independently reinspected |

## Executed evidence

[Staging readiness run46551571301](https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46551571301) passed on the verified source. [Machine-readable evidence](evidence/nginx-readiness-d0b3f6a.json) records:

- 29 Node configuration/Compose/permit tests.
- 25 Python identity, recovery, rollback and account-preservation tests.
- Real Nginx/Chromium regression including all six role views and native form submission.
- 30 PostgreSQL16/API checks, six synthetic accounts,83 enterprise tables in a disposable CI database.
- 12 Docker/Compose checks, including nonroot execution, read-only permit enforcement, fail-closed startup, restart recovery, synthetic production stand-in blocking on the shared bridge and readiness503 on database outage.

All fixture data is synthetic. Browser fixture uses a reserved invalid domain mapped to loopback; API client requests use loopback. No live database or external production integration is a test target. Existing live account credentials are not CI inputs or artifacts.

[Full independent verification46551571387](https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46551571387) retains the enterprise release gates:7 engineering tests and75 security behavioral tests pass; frontend/backend builds and migration/recovery pass;282 TypeScript diagnostics and static security findings fail. [Exact report](evidence/full-verification-nginx-d0b3f6a.json). These failures are not waived or represented as a completed enterprise platform.

## Remaining infrastructure access

Authenticated host/Coolify execution access is unavailable in this session. Browser reconnection was not attempted. The temporary workspace interruption recovered; source changes were published through the official GitHub connector without force. No claim is made that live accounts or the new image have been verified.

[The consolidated operations procedure](NGINX_STAGING_OPERATIONS.md) contains the only remaining host integration: update the clean staging-only source checkout to the verified commit, deliberately deploy the origin-fixed image to the same existing application, preserve the existing staging virtual host's certificate/Basic settings while adding its upstream include, install the recovery timer and run missing-only account review. It includes private credential transfer, existing-file loss handling and certificate/rollback procedures. None requires database reinitialization or existing credential rotation.

Management-reported staging login URL: https://totag-codex-staging.totaggroup.com/staging/login . Use the existing Basic gate plus the separate role account. This session cannot deliver live credentials without authenticated infrastructure access; do not substitute test-fixture passwords.
