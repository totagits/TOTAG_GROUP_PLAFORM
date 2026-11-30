# ADR-0002: Explicit SaaS and catering access-token contracts

Status: implemented within approved security rehabilitation, 2026-11-30.

Use the existing jsonwebtoken implementation with an explicit HS256 allowlist. Centralize access-token issuance and validation in `server/core/accessTokens.ts`. Share only the validated signing configuration and implementation; SaaS and catering have distinct audiences and purposes.

| Contract | SaaS | Catering |
|---|---|---|
| Issuer | totag-enterprise-platform | totag-enterprise-platform |
| Audience | totag-saas-api | totag-catering-api |
| token_use | saas_access | catering_access |
| Subject | Exactly the validated userId | Exactly the validated staffId rendered as a string |
| Required identity | userId, tenantId, email, role, explicit permissions and admin flag | Positive staffId, role, username and names |
| Lifetime | Default 900 seconds; configurable 60–3600 | Same policy |

Require issued-at and expiration, reject future not-before and unreasonable future issued-at, and reject lifetimes beyond one hour. Require a single exact audience and reject oversized, malformed, unsigned, tampered, wrongly signed and wrong-purpose tokens. Parse bearer headers consistently and reject ambiguous values. Return only schema-validated identity fields to middleware.

Both actual authentication middleware functions are tested without importing application startup. Catering middleware is extracted from the legacy router so its tests do not create tables or contact a database. This isolation does not claim the entire router is safe to start.

Use numeric `ACCESS_TOKEN_TTL_SECONDS` rather than the old unvalidated JWT_EXPIRES_IN string. The sanitized environment template documents the new setting. Legacy access tokens lacking this contract are intentionally rejected. When the independent staging application is eventually deployed, users must sign in again. No deployed production service, credentials or sessions were changed by this source work.

Further identity work remains open: durable sessions/revocation, refresh rotation, MFA, key rotation, recovery-token lifecycle, current membership/permission lookup, tenant-aware repositories and worker/corporate legacy authentication. Short-lived signed claims do not prove a user's database membership is still active. Catering's existing staff model has no tenant field; this slice does not establish catering tenant isolation.

The legacy recovery/email helpers are not access-token issuers and cannot substitute at either hardened access boundary. Their own lifecycle, replay protection and scoped verification still require rehabilitation. No new insecure recovery endpoint is introduced.

Checkpoint before implementation: `da6461da35cf98552e966ec741c333fa851ea9bc`, tag `codex/pre-token-contract-hardening`. Preserve original assessment and earlier source commits as ancestors; use only non-force updates to codex/enterprise-platform.
