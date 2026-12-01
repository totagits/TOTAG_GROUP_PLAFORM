# UI001 targeted browser acceptance correction

Implementation: `f924f458a2524b002bab62a135f0074b9dfdef94` on `codex/enterprise-platform`.

## Failure and correction

The failed run for `67fd345` passed the administrator's desktop, tablet, mobile,
320px narrow mobile and 1024px layouts, then failed during the all-subsidiary
navigation loop after Cargo and FARM. Its uploaded artifact contains five
responsive screenshots; it contains no failure trace or Petroleum screenshot.

Petroleum Services rendered `calculatedQuote` without declaring it. The resulting
JavaScript ReferenceError prevented the page, including its corporate header,
from rendering. The accessible homepage locator therefore correctly found no
control. This was an application render defect, not an insufficient timeout.

The correction declares nullable quote state and updates it from the existing
local estimator handler. It adds no network calls or external integrations.
The browser acceptance test now also rejects uncaught application errors.
The original accessible-name, visibility, viewport, hit-testing, subsidiary,
role-authorization and single-login assertions remain in place.

## Verification

Local staging build, JavaScript test syntax and Git whitespace checks passed.
GitHub Actions navigation acceptance passed: one browser test, zero failures,
zero skips, with 41 recorded checkpoints. All six synthetic review roles passed
desktop (1440x900), tablet (820x1180) and mobile (390x844) navigation and workspace
authorization checks. The administrator also passed 320x568 and 1024x768 layouts
and all nine subsidiary destinations, including Petroleum. Exactly six application
logins were recorded; navigation did not require duplicate authentication.
Anonymous HTTPS access was denied by Nginx Basic Authentication. Cookie/JWT,
area and audit permissions, rejected cross-area writes and integration quarantine
assertions passed. No uncaught application errors were observed.

Machine-readable checkpoint evidence: `UI001_BROWSER_EVIDENCE.json`.
The workflow artifact contains six screenshots and its original `evidence.json`:
https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46657645352/artifacts/15491139562

This is focused UI acceptance evidence, not an enterprise-wide release approval.

Workflow: https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46657645352

## Operational scope

No live deployment was performed. No infrastructure, credentials, live account,
database, Nginx, certificate, recovery service, production or DeepSeek changes
were made. This correction is a candidate for the existing manual staging
deployment process. Enterprise modules and external integrations remain
quarantined; these tests exercise the approved synthetic review workspaces.
