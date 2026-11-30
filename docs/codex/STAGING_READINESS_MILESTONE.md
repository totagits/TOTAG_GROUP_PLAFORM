# Restricted staging readiness milestone

Project: TOTAG Enterprise Platform — Codex Edition.

Verified implementation source: **a7a645264272408cdd14c75c4f9245a65cce4ba8**.
[Staging readiness run46453303812](https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46453303812) **passed**.
[Independent full verification run46453303959](https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46453303959) **failed two legacy gates**.

| Verification | Executed result |
|---|---|
| Strict staging configuration | 23 tests passed;0failed |
| PostgreSQL16 / application integration | 28 checks passed (29 Node test records including parent);0failed |
| Image smoke checks | 6 passed |
| Full-repository security behavior | 75 tests passed |
| Full-repository engineering | 7 tests passed |
| Frontend and backend builds | both passed |
| Existing migration and recovery gate | passed |
| Full-repository TypeScript | failed,282diagnostics |
| Static security enforcement | failed, existing unresolved findings |
| Actual Coolify deployment/TLS/env values | not executed; no infrastructure session available |
| Actual shared-server network isolation | unverified release hold |

The Docker build and default nonroot entrypoint ran against an isolated private PostgreSQL16 container. Initial migration created all83 enterprise schema tables plus the separate staging support schema. Repeated migrations were a no-op. Injected migration SQL rolled back both DDL and journal changes. Checksum tampering, nonempty unjournaled databases and concurrent migration locks were rejected. Both the administration CLI and startup exited1 on an invalid migration state without leaking secrets.

Six role accounts were provisioned with generated passwords, bcrypt12 hashes and a0600 private output file. Real login, host-only Secure/HttpOnly/SameSite cookies, session-bound JWTs, strict origin checks, credential revocation, role changes, logout, throttling, persisted task submissions/approvals and auditor restrictions passed. A Basic-auth proxy emulator demonstrated the Authorization-header conflict; the separate application cookie gate and Bearer token worked together.

A synthetic production stand-in on another private Docker network was unreachable. This validates the **tested isolated topology**, not management's shared Coolify host. A final database-container stop returned readiness503 while the Node process remained live with liveness200. The initial run46452955307 intentionally remains failed: it exposed the idle-pool error corrected by a7a6452.

The candidate offers the gated website and a clearly labeled synthetic review workspace at **/staging**. Unreviewed enterprise endpoints and every payment/email/provider route are quarantined with503. It does not claim completed finance, HR, catering or multi-tenant ERP functionality.

[Exact deployment procedure and remaining Coolify settings](STAGING_DEPLOYMENT.md).
[Sanitized staging evidence](evidence/staging-readiness-a7a6452.json).
[Full-repository evidence](evidence/full-verification-a7a6452.json).

Decision: ready for a **restricted staging rehearsal once infrastructure prerequisites are satisfied**; hold public deployment until staging-only role bootstrap, exact DSNs/secrets, cookie-gate/proxy setting and host isolation are verified. Full enterprise release remains blocked by the separate legacy gates. No production, DNS, existing databases or DeepSeek changes were performed.

Publication preserved ee67867 and all prior history. Source a7a6452 is three fast-forward commits after0c9990e; no force push, reset or recreation. The local host became unavailable during work. Its unpublished draft and recovery bundles were neither overwritten nor discarded; hosted work used the official GitHub connector and disposable GitHub runners.
