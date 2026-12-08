# PSE Visual Builder — verified release checkpoint

- Checked: 2026-12-08 (Asia/Ho_Chi_Minh).
- Scope: release and production acceptance for Visual Builder selection feedback, not unrelated CMS authoring work.
- Target: `pse.vn`, `ngocnhanvo/psevn-astro@master`, `ngocnhanvo/psevn-php@master`, `ngocnhanvo/psevn-actions@main`.
- Mode: `auto-build`; write gateway: `bypass`.
- **Overall: DONE for this Visual Builder source-only release and read-only live acceptance.**

## Source and deployed revision

- Astro `master`: `8e6f840fede252d5b797458e657add1216fea916` (selection feedback: readonly neutral, exact writable cell blue only after canonical WP inspection).
- PHP `master`: `190001cad0e1e29b687633de3e440785b9ccd5f9` (compact Builder workspace), already FTPS-deployed with **#47899510557 SUCCESS**; no repeat PHP release.
- Previous release trigger **#47971682040 FAILURE** due `NO_PENDING_CHANGES`, `pending=0`, `force=false`; no deploy from that attempt.
- Authorized a newly scoped one-time exception in the **existing** WordPress Build Website -> VPS Direct production path only. Guard validated exact Astro/PHP SHA and request purpose, source HEAD drift and push run attempt=1; it did NOT bypass authenticated WordPress nonce, privilege, or lock.
- Approved request commit: `0445e543c8db1b596b8020c7bd1ac1b9f8a87222` in Actions `main`; trigger **#47972330919 SUCCESS**, log `PSE_VB_RELEASE=PASS_EXACT_ASTRO_PHP_SHA`, `PSE_WP_BUILD_REQUEST_MODE=owner-approved-exception` and `VPS đã tiếp nhận yêu cầu build PSE`.
- The temporary exception step was **removed** after trigger acceptance in Actions commit `c37aacf494166f0570c17950ed4c87f2175f760f`; ordinary future builds remain fail-closed for `pending=0`.
- Critically, a *separate authenticated WordPress live status readback* on **#47973426537 SUCCESS** reports
  `PSE_WP_VPS_REVISION=PASS source_sha=8e6f840fede252d5b797458e657add1216fea916 transport=direct state=success active=false`.
  This is signed VPS worker result surfaced by WordPress's existing `vcs_check_build_status` endpoint, not just the trigger's HTTP acceptance.

## Postrelease acceptance (all read-only)

- **#47973426537 SUCCESS:** canonical Contact `0:address` is blue dashed outline only after WP exact-cell verification; selection moves to `0:phone` and leaves no extra blue; real WordPress source mapping; image/text editors, menu, Footer, five native table sources and responsive public Footer checks passed. Log `PSE_VB_SELECTION_FEEDBACK_LIVE=PASS address_blue_exact_cell=PASS phone_moved=PASS no_extra_blue=PASS NO_CMS_WRITE=PASS`.
- **#47972585762 SUCCESS:** first independent selection-feedback live QA before adding signed revision assertion; same feature and native-cell checks passed.
- **#47972982269 SUCCESS:** production-first Preview, real image skeleton, quick/slow loading, `rapid_10`, out-of-order response guard, latest Footer selection, no stuck loader; `NO_CMS_WRITE=PASS`, `NO_BUILD=PASS`.
- **#47972713287 SUCCESS:** production home, WordPress user endpoint, robots, sitemap HTTP 200 and correct structures; 9 published page smoke probes HTTP 200 and 0 absolute legacy PSE origins; `GET_ONLY`.
- Banner dot: `NOT_TESTED_NO_VISIBLE_SLIDER` in current home; this was not falsely counted as passed. Production CMS Save/REST-write roundtrip was not performed since acceptance was specifically read-only; no unrelated WordPress content was touched.

## Evidence

- WordPress release request: https://github.com/ngocnhanvo/psevn-actions/actions/runs/47972330919
- Signed VPS revision and Visual Builder source click: https://github.com/ngocnhanvo/psevn-actions/actions/runs/47973426537
- First exact-cell live QA: https://github.com/ngocnhanvo/psevn-actions/actions/runs/47972585762
- Postrelease skeleton/rapid-click: https://github.com/ngocnhanvo/psevn-actions/actions/runs/47972982269
- Postrelease SSR smoke: https://github.com/ngocnhanvo/psevn-actions/actions/runs/47972713287
- Earlier production PHP release: https://github.com/ngocnhanvo/psevn-actions/actions/runs/47899510557
- Exception cleanup: https://github.com/ngocnhanvo/psevn-actions/commit/c37aacf494166f0570c17950ed4c87f2175f760f

## Next session

No follow-up deploy or re-run is needed for these already-successful commits. For a new change, re-check live source HEAD and signed VPS status; do not reuse the spent one-time exception, perform synthetic CMS edits, or rerun source-only builds solely because a checkpoint exists.
