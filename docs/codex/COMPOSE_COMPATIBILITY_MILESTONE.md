# Compose compatibility correction: executed evidence

Verified implementation source: **9f44009d98c19a761acc7b42590b064ee2ec043a**. Published only to codex/enterprise-platform with the full earlier history preserved.

[Staging verification run46532810179](https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46532810179) **passed**. [Sanitized evidence](evidence/compose-readiness-9f44009.json).

| Executed check | Result |
|---|---|
| Node configuration, actual Compose parser and permit tests | 30passed;0failed |
| Python container identity/mount rejection tests | 10passed;0failed |
| PostgreSQL16 / HTTP API integration checks | 28passed;0failed (29 Node records including parent) |
| Image / actual Compose runtime checks | 12passed |
| Existing security behavior / engineering | 75 /7passed |
| Existing frontend/backend builds and migration/recovery | passed |
| Full-repository legacy gates | still fail:282 TypeScript diagnostics and static security findings |

The hosted runner built the existing Dockerfile unchanged and started the real staging Compose definition with an overlay changing only the synthetic image tag and host test-directory path. The existing disposable PostgreSQL16 resource was reused; no database or proxy is defined in the release Compose file. Both release networks are external. The test runner provisioned its own synthetic data; no live database or credentials were accessed.

Actual Docker inspection confirmed the original resource UUID, Compose project/service identity, node runtime, zero published host ports, read-only bind and byte-for-byte preservation of the synthetic existing Basic Auth verifier. A write attempt as container root failed. Without an isolation permit, the listener remained closed. With the reviewed namespace controller, readiness returned200, the same-bridge production stand-in was unreachable, policy replacement/restart recovery succeeded, and stopping PostgreSQL yielded readiness503 with liveness200.

The HTTP integration test uses a real forwarding Basic-auth proxy that strips Authorization after checking it. The independent JWT in X-Codex-Access-Token and the secure application session still authorize the protected API. TLS/router labels are configuration-tested; actual Coolify HTTPS verification remains part of management's manual release.

The first parser-only hosted run exposed a Compose-version serialization difference: v2 omits false defaults while the local v5 client emits them. The test now checks effective false/not-true plus the explicit source setting. The read_only requirement was not relaxed; engine-level mount enforcement and the controller's RW=false validation remain mandatory.

The pinned Coolify4.7.10 source was reviewed for Raw Compose parsing, required runtime-variable interpolation and project naming. Its Raw parser uses list-form management labels and coolify.applicationUuid; the file matches that contract and does not require an additional numeric management-ID variable.

Management confirmed the infrastructure defect: Custom Docker options rejects --mount and its directory Storage UI cannot express the required read-only binding. The correction moves the binding to the Compose definition and securely accepts generated container names only with the complete project/service/resource identity. Wrong or ambiguous bindings still abort before network mutation.

[Exact manual Coolify configuration and release procedure](CODEX_COMPOSE_DEPLOYMENT.md). Preserve current runtime values, the existing restricted DSN and the existing Basic Auth verifier. Use the same Application, Docker Compose strategy, /docker-compose.codex-staging.yml and Raw deployment mode; remove only conflicting mount configuration from the old UI path. No database setup or credential rotation is part of this change.

No browser connection or live Coolify deployment was attempted. Management retains the final configuration/deployment step. Production, DeepSeek, the existing database, its credentials and all earlier recovery checkpoints were left untouched by this correction. The full enterprise release remains separately blocked by legacy gates; the restricted review candidate is not presented as a completed ERP.
