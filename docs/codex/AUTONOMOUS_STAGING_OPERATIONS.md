# Current staging operations

The current deployment procedure is [Coolify4.7.10 Compose compatibility correction](CODEX_COMPOSE_DEPLOYMENT.md). It supersedes the earlier Custom Docker options and Persistent Storage UI mount procedure.

Use the existing Application jdgcokfvxgxdzfowwwelspet, branch codex/enterprise-platform, database totag-codex-db, configured restricted credentials, initialized83-table schema and dedicated internal database network. Do not repeat database setup, rotate credentials, create a second application, publish host ports or add a database/proxy container.

Management confirmed that Custom Docker options rejects --mount, and that the directory Storage UI cannot express read-only access. The application must instead use the reviewed docker-compose.codex-staging.yml long-form read-only bind. The controller continues requiring RW=false and a valid namespace/boot-bound permit. Its Compose selection additionally binds service, project, original resource UUID and management labels; generated container names are supported.

Management will perform the final Coolify configuration and deployment manually. This engineering correction makes no browser connection and performs no live deployment. The runbook lists the precise build strategy, Compose path, Raw mode, runtime references, reuse of existing HTTPS/Basic Auth configuration, identity checks, health check, controller invocation and recovery steps.

Historical executed infrastructure evidence remains in [STAGING_INFRASTRUCTURE_MILESTONE.md](STAGING_INFRASTRUCTURE_MILESTONE.md). That earlier report predates the credential configuration and the management-confirmed mount compatibility defect; its missing-credential request is not a current requirement. Existing recovery bundles, database backups and source history are preserved.

The controlled migration script remains available for separately approved future migrations with private backup and a pinned source commit. It is not needed for this Compose compatibility change. Application account provisioning remains the existing staging-only administration command after readiness is verified; passwords belong only in private account files and never in source, chat or logs.
