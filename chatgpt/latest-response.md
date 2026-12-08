# PSE Visual Builder — Editable Footer headings (DONE 2026-12-08)

- Scope: three existing PSE public Footer titles **Thông tin doanh nghiệp**, **Chứng nhận**, **Thông tin xác thực** are now individually editable through protected WordPress Info scalar post meta, mirroring the verified Aqua concept but NOT copying Aqua-specific content or changing current PSE styling/layout. VI/EN defaults preserve existing public text.
- Astro production source `ngocnhanvo/psevn-astro@master`: **`5ea20cddaa1df76bdabc7feaa2c0d52f0aed713a`**. `Footer.astro` renders the three locale values from `WPInfo.footerCopy`, the Info mapper consumes the scoped `esc_footer_copy` REST field, and Visual Builder Preview offers precise field selection, WordPress-verified blue outline, live reversible draft and saved-value patch only on the matching field.
- PHP production source `ngocnhanvo/psevn-php@master`: **`722b7c56d9f46949461bc8daebfd8ceba7b3fe06`**. `shared-footer.php` adds three post-meta fields with VI/EN defaults, authenticated/nonce/ticket/locale-scoped WordPress Info read and Save with optimistic version, readback/rollback and build change log; `shared-footer-ui.php` exposes the existing editor. Existing contact, company name, footer assets and their independent ownership remain unchanged.
- Source-only CI **#47982530999 SUCCESS** (PHP lint/tests, Astro compilation/Vitest); PHP-only guarded FTPS **#47982656407 SUCCESS** (`changed=2 checked=21 cleanup_pending=0`).
- Approved one-time authenticated WordPress Build Website -> VPS Direct release **#47982900037 SUCCESS**. Scoped exception was immediately removed by Actions commit `22198c7e47f385e9be2a4bbf468e2128ecaad6a3`; normal build protections restored.
- Signed, independent WordPress/VPS production revision readback on final Playwright QA **#47983725110 SUCCESS**: `PSE_WP_VPS_REVISION=PASS source_sha=5ea20cddaa1df76bdabc7feaa2c0d52f0aed713a transport=direct state=success active=false`.
- Real authenticated WordPress + Astro Preview production QA **#47983725110 SUCCESS**: three separate `PSE_FOOTER_TITLE_EDIT=PASS` for `footer_title_company`, `footer_title_certifications`, `footer_title_verification`; exact WordPress Info field verified, input edited in place, Preview live draft and Cancel restores previous text; `NO_CMS_WRITE=true`. Footer public responsive parity **1440/768/390 PASS**, existing native Contact, news tab normal click/Alt+click, menu, image, section controls and FAQ source regression PASS.
- Initial QA **#47983041976 FAILURE**, diagnostic QA **#47983436113 FAILURE** were due to QA using `innerText` (CSS uppercase transformation) instead of canonical DOM `textContent`; live Inspector was fully active with WordPress Info #62. Corrected QA, final **#47983725110 SUCCESS**. No extra source deploy needed. Preserve the original news-tabs behavior, per user's explicit prior rollback instruction.
- No production Info Save/REST mutation was performed in QA. This verifies edit controls, safe draft, Undo and the source writer's code/test contract, but an actual user-driven Save is separate.

Evidence: [Final live QA](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47983725110) | [Source CI](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47982530999) | [Guarded PHP FTPS](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47982656407) | [WordPress release](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47982900037).

---

# PSE Visual Builder — Full-right-panel loading parity with Aqua

- Checked: 2026-12-08 (Asia/Ho_Chi_Minh). Overall: **DONE** for this scoped skeleton/inspector UI change.
- Source PSE PHP `ngocnhanvo/psevn-php@master` commit `9c491d46b75220676290c4a1e497fb70a391021c` (plugin code introduced at `28b0334c1817f5393b2e704ee2d896c8d5377df5`, fixture follow-up).
- Aqua comparison was read-only: `ngocnhanvo/aquathanhxuan-php@master` `e9caba0e32a41ff4c550c82a342675a052ba8925`. Copied **behavior**, not full plugin or its unrelated contracts: while loading, sidebar marks `data-esc-vb-loading`, hides every sibling and fills content area with a white skeleton; after finish/reset restores Inspector controls. PSE's existing rapid-click sequence ID and 650ms visibility are preserved.
- Source contract CI **#47977073997 SUCCESS** (initial CI #47976949667 failed due outdated test DOM fixture lacking `closest()`, then fixture was updated and passed).
- Guarded PHP-only FTPS **#47977205699 SUCCESS**: `source_sha=9c491d46b75220676290c4a1e497fb70a391021c`, changed=1, checked=21, cleanup_pending=0, NO_ASTRO_BUILD=PASS, NO_CMS_WRITE=PASS.
- First postdeploy QA **#47977490300 FAILURE** solely because an old assertion expected section actions to be visible **during** the new full-panel loading overlay. On that run, real item full-panel `322×669px` and shared section loader `322×669px` already passed. Actions test adjusted to wait for the latest load before asserting controls.
- Final live read-only QA **#47977798091 SUCCESS**: `PSE_VB_FULL_PANEL_SKELETON=PASS kind=item dimensions=322x669 siblings_hidden=PASS`; `kind=section` same measurements (through shared section-loading API); `PSE_VB_FULL_PANEL_RESTORE=PASS`, `PSE_BUILDER_CLICK_TO_DISCLOSE=PASS after_latest_loading_settled=true`, `rapid_10=PASS`, `stale=PASS`, `stuck_loading=NONE`, Footer rapid-click PASS.
- Existing Astro `8e6f840fede252d5b797458e657add1216fea916` unchanged and no new website build needed.
- No CMS source Save performed, no extra WordPress records created.

Evidence: https://github.com/ngocnhanvo/psevn-actions/actions/runs/47977073997
FTPS: https://github.com/ngocnhanvo/psevn-actions/actions/runs/47977205699
Live Playwright: https://github.com/ngocnhanvo/psevn-actions/actions/runs/47977798091

---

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
