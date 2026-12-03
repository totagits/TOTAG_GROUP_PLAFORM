# FA-01 regression evidence — interim checkpoint
Date: 2026-12-02
Baseline: b8a7a94
Independent branch: chatgpt/fa-01-media-content

## Verified results
- Source 436ee7d3a9d2d0395139244b3a4709c28b088e9e; run https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46920433567; job 143600040190.
- Successful build, three focused media assertions, 41 navigation/authorization checkpoints, nine subsidiaries, six synthetic roles and six application logins.
- Desktop, tablet, mobile, narrow mobile and small desktop navigation covered.
- Test environment: disposable loopback HTTPS/Nginx/PostgreSQL 16; not live Coolify.
- Artifact: codex-staging-navigation (15627262120).

## Additional verification
- Commit 3a4cca6985470351e706d8f725f0975756714593 adds dedicated Catering/Solar image decode, next/previous, reduced-motion and failure-fallback checks; [Run 46921688175](https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46921688175) completed successfully: 51 browser checkpoints (41 previous plus 10 dedicated media checks), three focused media tests, successful build. Catering and Solar actual image decode, next and keyboard previous, reduced motion passed at desktop/tablet/mobile; forced Catering image failure passed; neutral Petroleum, IT and Merchandise heroes passed.
- Commit c1411214ad43621df8f951f7254e0b7a9003ceca enables the existing isolated staging readiness workflow for this branch.
- Staging readiness [run 46921946630](https://github.com/totagits/TOTAG_GROUP_PLAFORM/actions/runs/46921946630) at f8b3e44 completed successfully. Job 143605701229 confirms environment contracts, Compose identity rejection, UID1000 permit access, Nginx/Chromium and isolated staging image/PostgreSQL16 tests. This is isolated CI evidence, not live deployment acceptance.

## Outstanding acceptance
Replacement photos for Petroleum, IT, Merchandise, Construction, Stationery and model-specific Solar products have not been acquired or installed. Management authorized suitable media categories, not ownership or licensing claims. Existing neutral fallback remains. Actual image provenance, remaining corporate claims, complete media inventory and final defect resolution remain open.
No merge, deployment, production or live database changes authorized. FA-01 is not closed.

## Superseding media installation checkpoint
Three approved JPEGs uploaded and linked. Run 46950454949 at bda664c passed 60 browser checkpoints; run 46950045587 at bb5eb6a passed including source/build checksum verification. Readiness runs 46950454937, 46950045625 and 46949883623 report overall success. Earlier outstanding statements above describe historical checkpoints, not current installation status. See FA01_DEFECT_RESOLUTION_REPORT.md for remaining deferrals and approval gates. No deployment authorized.

## Live correction checkpoint
Deployed 94cce38 showed intermittent blank homepage and missing images, subsequently rendered in management screenshots; root cause unconfirmed. Corrective branch chatgpt/fa-01-live-corrections: homepage optional intro, greeting suppression, image retry, Solar legacy authentication containment and synthetic Petroleum labeling. Browser run 46998782388 at 67ac1be passed 92 checks including 27 subsidiary/viewport render checks, six review roles and Merchandise retry. Readiness run 46998789219 at 050d9d9 passed all configured steps. Further content corrections bc645dd through 9b3428c and test commit 152930d require fresh CI. Full claim review and live authenticated acceptance remain open. No corrective deployment performed.
