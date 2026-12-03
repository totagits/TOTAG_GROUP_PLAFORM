# FA-02C.7 Consolidated administration acceptance

Runtime evidence baseline: `a3e7a604a59679653368aa3b48e7845d996739bb`. Engineering branch: `chatgpt/fa-02-identity-rbac`.
The administration candidate was exercised against disposable PostgreSQL 16 and loopback HTTPS through Nginx Basic authentication.

| Area | Accepted evidence |
| --- | --- |
| Organization, departments and positions | Headquarters and nine subsidiary reference records. Organization-scoped management, constrained parent relationships and persisted audit events. |
| Roles and permissions | Explicit organization-wide administrative grants, restricted delegation, protected assigned roles and no self-grant. |
| Onboarding and assignments | Inactive enterprise profiles, validated home and destination assignments, and no credentials at onboarding. |
| Activation and credentials | Explicit authorization, eligibility of active assignments, hashed single-use 15-minute setup codes, password changes and suspension. Existing sessions are revoked on credential changes and suspension. |
| Active reassignment | Browser-covered transfer denial without destination authority, successful scoped transfer, session revocation and paired audit events. |
| Oversight | Organization-scoped audit permission, action and subject filters, stable pagination and denial of audit mutation by the application database role. |
| Review boundary | Enterprise employee workspace stays separate from synthetic task and audit authority. Legacy ERP APIs remain quarantined during acceptance. |

- [Staging readiness on the runtime baseline](https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/47028946457). 40 PostgreSQL integration tests; the job also covers runtime configuration, Nginx, readiness and recovery.
- [Browser acceptance on the runtime baseline](https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/47028946432). 101 checkpoints, including the six review workspaces and the enterprise employee lifecycle and oversight flows.

## Release gates

The [independent verification workflow](https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/workflows/codex-verification.yml) also runs on pushes to the identity branch. It exercises engineering tests, security behavior and static enforcement, both builds, TypeScript and database migration/recovery. Use the workflow result for the exact published commit in any release decision. Historical typecheck and static enforcement failures remain open until the independent gate passes. The earlier tracked verification report came from a dirty worktree and is historical evidence only.

This acceptance applies to the isolated administration candidate. Live Coolify verification, legacy business-record ownership across subsidiaries, and unrestricted production release remain outside this acceptance. A live migration and any grants to real accounts require separate management authorization, a database backup and rollback procedure, a restricted migrator, and post-deployment verification.
