# SaaS and catering access-token foundation

Date: 2026-11-30. Scope: approved security rehabilitation, independent Codex branch only.

## Implemented

Added a shared, explicit JWT access-token contract for SaaS and catering. Both domains now validate algorithm, signature, issuer, exact audience, token purpose, required identity, subject agreement, issued-at and expiration. SaaS requires trusted tenant identity and explicit permission/admin claims. Catering credentials cannot substitute for SaaS credentials, or vice versa, even when both use the same signing key.

Tokens default to 15 minutes, with validated configuration from one minute through one hour. Missing/invalid security configuration still fails closed. Legacy tokens without the new contract are rejected; any future independent staging rollout requires fresh login. This is a source change, not a deployed session migration.

Extracted catering authentication middleware and the bearer parser for direct execution tests without importing legacy startup, runtime schema creation or provider code. The real SaaS middleware is also exercised. Login credential hashing and existing record ownership policies have not been represented as completed by these token tests.

## Local verification

Security behavior tests: **67 passed, zero failed/skipped**; previous published security suite had 29 tests. Engineering tests: **6 passed, zero failed/skipped**. Backend bundle build passed. TypeScript reports **283 existing diagnostics**, down from 284 after replacing the incorrectly typed expiration string with the numeric lifetime contract. Newly added core authentication modules have no compiler diagnostics.

Negative tests include wrong issuer/audience/purpose/subject/key/algorithm, unsigned and tampered tokens, missing tenant/permissions/admin claims, missing expiry/issued-at, expiration, future activation/issuance, excess lifetime, malformed/oversized input, cross-domain substitution, invalid identities/configuration and legacy catering tokens. Middleware rejection tests confirm next is not called on rejected credentials.

Hosted run https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46413228362 verified source `5e9f9ebfeefe3aeef12a8d80038778b0aed6449b`: 67 security tests, six engineering tests, both Linux builds and PostgreSQL migration/recovery passed. TypeScript (283 diagnostics) and static security enforcement still failed. Actual JSON is in `evidence/hosted-token-contracts-46413228362.json`.

## Remaining gates

The platform remains release-blocked by TypeScript debt and unresolved security findings. Signed claims are not live account/session revocation or database tenant enforcement. Worker authentication, plaintext legacy corporate comparison, private-route coverage, authorization/delegation, secure recovery, durable sessions, MFA and migration reconciliation remain open.

The full WP-04 identity program is still in progress. This milestone supplies the scoped access-token implementation and evidence, not acceptance of every identity/security requirement. No staging or production deployment was performed. Production, DNS, databases and the DeepSeek Harness tree remain outside this implementation's write scope.

Architecture decision: `ADR-0002-access-token-contracts.md`. Recovery checkpoint: `codex/pre-token-contract-hardening` plus retained source-only recovery bundles. Exact-history publication already works through the official connector; no obsolete developer service is used or required.
