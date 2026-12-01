# FA-00 audit checkpoint 1 — source recovery and initial findings

Audit target: `01baecb0bdbc6a9db4205f2644b07a7600f15a0c`.
Workspace recovered clean on `codex/enterprise-platform`; no application changes.
This checkpoint is partial, not a completed functional acceptance report.

The supplied management screenshots are observations, not proof of backend
completion. Existing UI001 run 46657645352 verifies navigation and six synthetic
review roles, not operational ERP workflows. Its staging readiness companion
46657645397 passed; independent verification 46657645332 reports 280 TypeScript
diagnostics and static-security enforcement failure.

Initial source review confirms:

- Petroleum uses the Pylontech battery photograph for three fuel captions
  (`client/src/pages/petroleum.tsx:105`).
- IT uses a FARM surveyor photograph for server/software/cybersecurity captions
  (`client/src/pages/it-services.tsx:310`).
- FARM provenance/GPS/certificate hashes come from a frontend constant explicitly
  labelled mock (`client/src/pages/farm/home.tsx:72`). Authenticity is unverified.
- Order tracking embeds a demonstration customer and transaction
  (`client/src/pages/order-tracking.tsx:35`). Personal contact values will not be
  copied into audit deliverables.
- Solar staff access trusts `totagAdmin` in localStorage and accepts a nonempty
  username (`client/src/pages/solar.tsx:1139,1226`). This is not server authorization.
- Legacy enterprise APIs are quarantined by `staging/server.mjs:89`. Six review
  roles operate a separate transactional synthetic task workspace.
- Solar's five primary gallery files and Catering's five hero files exist as
  tracked JPEGs. Their management-observed loading failures are not yet explained
  by missing files. Three alternate Solar gallery filenames do not exist.
- SaaS advertising says 14 modules; the seed catalog defines 19. Exact module,
  route, persistence and workflow mapping remains in progress.

No live browser session, database, seed, credentials, infrastructure, deployment,
integration activation or application remediation was attempted. Outstanding:
complete all route/module inventories, data and authorization review, classification
registers, workflow matrices, count reconciliation and final audit report.
