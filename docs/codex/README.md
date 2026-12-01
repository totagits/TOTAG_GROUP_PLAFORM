# TOTAG Enterprise Platform — Codex Edition

Current verified staging work: [Nginx origin correction and recovery milestone](NGINX_ORIGIN_MILESTONE.md), implementation d0b3f6a, [passing CI](https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46551571301). Management's deployment960f9ac is preserved. [Current host Nginx operations](NGINX_STAGING_OPERATIONS.md) supersedes earlier proxy/deployment-pending instructions. Live account inventory, credential delivery and corrected-image rollout require authenticated infrastructure access.

The independent branch is published at https://github.com/totagits/TOTAG_GROUP_PLAFORM/tree/codex/enterprise-platform. Original assessment `ee67867`, source milestone `2f8eb82`, all subsequent commits and retained recovery bundles are preserved. All remote updates use the official GitHub connector on this branch without force. The obsolete developer service is not used.

| Source milestone | Executed security / engineering tests | Builds | PostgreSQL evidence | Remaining release gates |
|---|---|---|---|---|
| c2d3f8e — hosted verification fixes | 29 / 6 passed | Frontend/backend passed | Migration, numeric/rollback, dump/restore passed | 284 TypeScript diagnostics; static findings |
| 5e9f9eb — scoped access-token contracts | 67 / 6 passed | Frontend/backend passed | Migration/recovery passed | 283 TypeScript diagnostics; static findings |
| e2eb854 — corporate password persistence | 75 / 7 passed | Frontend/backend passed | Actual corporate create/login, disabled/plaintext rejection, migration and recovery passed | 283 TypeScript diagnostics; static findings |

Reports: [publication](PUBLICATION_AND_HOSTED_QA.md), [token foundation](TOKEN_CONTRACT_MILESTONE.md), [credential storage](CREDENTIAL_STORAGE_MILESTONE.md). Decisions: ADR-0001 and ADR-0002. Governing requirements: MASTER_SPECIFICATION.md. Each report links actual immutable source commits and hosted runs; authored but unexecuted work is distinguished from passing tests.

The platform is not release-ready. Remaining work includes worker identity/backdoors, authorization and private-route coverage, tenant-aware repositories and delegated access, durable sessions/MFA/recovery, controlled migration reconciliation, permanent audit, verified payment adapters and TypeScript/dependency debt. These gates remain enforced rather than hidden behind baseline exceptions.

Production, production databases, DNS, hosting configuration and existing deployments are outside the authorized write scope. DeepSeek Harness source/uncommitted work is preserved independently. No staging deployment has been performed. Institutional operational data is not merged into the central platform.


Restricted staging candidate: [readiness milestone](STAGING_READINESS_MILESTONE.md) and [exact Coolify procedure](STAGING_DEPLOYMENT.md). Source a7a6452 passed23 staging configuration tests,28 integration checks and6 image smoke checks. The separately retained full-repository gates still fail (282 TypeScript diagnostics and static findings). This candidate deliberately quarantines unreviewed ERP and external integration endpoints; production and DeepSeek remain untouched.

Current staging operations: [autonomous procedure](AUTONOMOUS_STAGING_OPERATIONS.md) and [actual infrastructure evidence](STAGING_INFRASTRUCTURE_MILESTONE.md). The staging database has been initialized and privately isolated. The remaining credential handoff is the existing application-role DSN; no new infrastructure token or manual engineering commands are requested from management.

Current compatibility correction: [Coolify4.7.10 Compose runbook](CODEX_COMPOSE_DEPLOYMENT.md). Reuses the existing application, initialized database, credentials and external networks. Management performs the final configuration manually; this source change does not deploy to Coolify.

Compose compatibility implementation and executed verification: [milestone](COMPOSE_COMPATIBILITY_MILESTONE.md), source9f44009, hosted staging run46532810179 passed. No browser reconnection or live deployment was performed; final Coolify configuration remains manual.

Current deployment architecture and origin correction: [host Nginx staging operations](NGINX_STAGING_OPERATIONS.md). Management reports960f9ac deployed and healthy. Earlier deployment-pending statements above are historical. Current code corrects native form Origin handling, keeps CSRF restrictions, and adds account inventory plus staging-only upstream/isolation recovery. Live account verification and private credential delivery require authenticated infrastructure access.
