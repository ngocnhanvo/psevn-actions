# ChatGPT latest response — PSE
- Date: 2026-12-08 (Asia/Ho_Chi_Minh)
- Project: pse.vn, Astro master / PHP master / Actions main
- Task: Tiếp tục đồng bộ và nghiệm thu tối ưu Visual Builder từ Aqua theo hợp đồng PSE.
- Status: PARTIAL

## HEAD and code delivered in this session
- Astro HEAD `8e6f840fede252d5b797458e657add1216fea916`. `src/pages/esc-builder/preview/[pageId].astro`: first-click neutral gray exact item/card selection, verified blue text field via trusted WP-origin postMessage, no CMS writes, preserve swap/readonly. Source commit: https://github.com/ngocnhanvo/psevn-astro/commit/8e6f840fede252d5b797458e657add1216fea916
- PHP HEAD `190001cad0e1e29b687633de3e440785b9ccd5f9`. `includes/text-editor-ui.php`: verify exact writable table/field/row before editor disclosure / blue text verification, don't disclose generic readonly item selection. `esc-visual-builder.php`: desktop compact toolbar, preserve controls, mobile stacked.
- Existing PSE Footer live draft/cancel and Product batch POST preserved; previous Astro `dd9e6b4`, PHP `36691d22`. Aqua referenced read-only, no source changes outside PSE.

## Validated and released
- Source CI https://github.com/ngocnhanvo/psevn-actions/actions/runs/47899399516 = SUCCESS. PHP syntax / WordPress source contracts / generated inspector JS / Astro Vitest and component parse. NO BUILD, NO FTP.
- Guarded FTPS https://github.com/ngocnhanvo/psevn-actions/actions/runs/47899510557 = SUCCESS. Exact pinned PHP SHA `190001cad...`; TLS, all 21 files SHA256 checked, exactly 2 files changed (text-editor-ui.php and esc-visual-builder.php), cleanup_pending=0; NO ASTRO BUILD, NO CMS WRITE.
- Previous Footer FTPS https://github.com/ngocnhanvo/psevn-actions/actions/runs/47897556262 = SUCCESS (was previously unconfirmed).
- Authenticated read-only browser QA https://github.com/ngocnhanvo/psevn-actions/actions/runs/47899741722 ended **STARTUP_FAILURE** with 0 jobs (no actual test, not UI FAIL). GitHub API refused rerun_failed_jobs with HTTP 403 'This workflow run cannot be retried'. Retry source marker commit `9c7f5aee2f5068747e3031ca6d664b2499966f67` and alternate focused skeleton read-only marker commit `78c40672d478d89cf1df30ebc34482cb2535dba3` were pushed, but as of last check no new runs appeared in Actions. Do not claim PASS. Both tests preserve NO CMS WRITE.

## Production Astro blocker: unchanged
- Astro new source is NOT proven deployed. Existing WordPress Build Website run https://github.com/ngocnhanvo/psevn-actions/actions/runs/47895836750 failed with `PSE_WP_BUILD=NO_PENDING_CHANGES` and `PSE_FORCE_BUILD_ONCE=false` (confirmed by job 146898023514 logs). No CMS content change; do NOT fake a CMS mutation or reuse unrelated legacy deployment path. Respect existing signed WP/VPS pipeline and its owner-approved force gate.

## Remaining work
1. GitHub Actions QA infra: diagnose 47899741722 startup_failure (zero jobs), check whether retries from commits 9c7f5aee and 78c40672 materialize. Run authenticated read-only native-cell and focused skeleton/rapid-click QA when runner works. If UI assertions actually FAIL, fix and rerun source CI/guarded PHP FTPS only if PHP changed.
2. When a legitimate WordPress change is pending or there is explicit owner-approved one-time force for this specific release, run normal Astro production build. Confirm deployed SHA and 1:1 public/Preview parity desktop + mobile.
3. Independent live Save/CANCEL/readback in narrow authorized scope only after approved Write Scope and backup. Do not fabricate edit/Save evidence.
4. Lightweight WP bootstrap remains intentionally unmerged: PSE uses ACF/media/permission mapping; require an opt-in isolated dependency test and rollback before default activation. Static/Product Preview already has versioned bootstrap source reuse and canonical Product POST batch; real cold/warm timing (Server-Timing, browser network) still NOT TESTED.
5. Review footer draft/cancel, Product batch, selected gray/blue, and toolbar after actual Astro deployment; keep DONE gated on real evidence.

## Workflow
Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: PARTIAL — chưa hoàn tất
