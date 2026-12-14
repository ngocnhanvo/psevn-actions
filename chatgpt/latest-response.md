# PSE RAG v7 — response / resume — 2026-12-14 ~22:50 Asia/Ho_Chi_Minh

**PARTIAL — 49/55 MUST PASS; 6 TODO: RG2-001, RG2-002, RG2-014, RG2-037, RG2-046, RG2-055.** Latest accepted matrix: 33 CI_PASS, 4 INDEX_PASS, 12 LIVE_PASS. No unsupported PASS awarded this turn.

## Durable evidence added this turn

- Canonical Astro checkpoint updated at [4113c9f](https://github.com/ngocnhanvo/psevn-astro/commit/4113c9f5ed9c3c4a03843ce56d624d439a8e2164) then [9857175](https://github.com/ngocnhanvo/psevn-astro/commit/9857175b30282f686621d73089746a0a558ab6ba).
- Independently confirmed exact scoped WordPress Cron execution, 5/5 oversized owner IDs, **without editorial writes, full rebuild or Astro deploy**:
  - [#49322529666](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49322529666) owner 82428, partial, document_count=0, ocr_pending=1, failures=1.
  - [#49323035706](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49323035706) owner 82564, partial, document_count=0, ocr_pending=1, failures=1.
  - [#49323642284](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49323642284) owner 82560, partial, document_count=1, ocr_pending=1, failures=1.
  - [#49325236304](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49325236304) owner 82529, partial, document_count=3, ocr_pending=1, failures=1, source rescan request commit 44949f0.
  - [#49325417821](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49325417821) owner 82562, partial, document_count=1, ocr_pending=1, failures=1, source rescan request commit 76efeab.
- Three <=16MiB missing owner PDFs **82410, 82548, 82777**: authorized source audit [#49320499791](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49320499791) discovered one public PDF link per owner but zero PHP importer candidate matches **before origin filtering**. Sanitized link-shape audit [#49323975844](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49323975844) SUCCESS: token contains expected upload path, but parsed pathname differs from exact expected path in all 3; no query/fragment/foreign origin/parse errors. Exact suffix remains unresolved; preserve strict host/realpath/upload size safety; do not blindly requeue.
- Last **successful independent FULL** source/index inventory [#49319689491](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49319689491) still observed 877 WP published, 858 parent indexed, 19 missing parent (1 page with visible body), 10,549 VI chunks, 403 PDF links **373 indexed / 30 missing**, 8/8 DOC indexed, 7/7 TablePress. Newer #49320499791 failed on FTPS timeout after authenticated WP audit; no later global count accepted. 22 of 30 missing PDF links were in original-SHA private OCR queue at last stable snapshot; 5 large rechecks subsequently queued one pending OCR each, not verified indexed.
- **One bounded OCR shard resumed via GitHub Actions rerun of identical original script/workflow**, existing run [#49307179201](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49307179201), new job **151782421862**, shard 0. In progress at last check at the six-page original-SHA long PDF checkpoint stage. Do not count OCR PASS until terminal job log, then independent WordPress ingestion/index proof. Other shards not rerun, no double writer.
- Live hosting resources PHP 8.3.37 FPM memory_limit 256M max_execution_time 30. Packed BM25 is source-only opt-in and not production activated; RG2-046 NOT PASS. One unrelated old schedule exception for owner 77116 was observed in health.json, not evidence of the small owner parser cause.

## Next only executor task

1. Read exact terminal job #151782421862 and private OCR count; do not launch overlapping shard0. Use existing scheduled/offline original-SHA OCR workflows only, avoid unbounded 877-source reindex.
2. Diagnose URL path tails for 82410/82548/82777 via authenticated **sanitized read-only** shape proof (no raw URLs in logs). Fix PHP importer candidate extraction only after cause is known, strict trusted origin/realpath/budget/locale invariants + regression and production safe release; then scoped source rescan and independent index proof.
3. Independent stable WP/index inventory after sidecars ingested, resolve residual PDF gaps and one visible nonindexed Page; RG2-001/002 remain TODO until complete reconciliation.
4. Finish RG2-014 real PDF page/table numeric order; RG2-037 distinct real absence / NOT_INDEXED / EXTRACT_FAILED / RETRIEVAL_ERROR with source+LIVE; RG2-046 WordPress PHP-FPM full publisher/search resource/time and rollback-safe compact opt-in; finally RG2-055 full 55-row independent CI+INDEX+LIVE.
5. Existing hourly automation ID 6b1edc69074481919d042de8d1dce509 is already configured; no duplicate task. Current source SHA on Actions request 76efeab and Astro checkpoint 9857175. Keep this file and canonical Astro checkpoint updated. A prior attempted authenticated JS diagnostic source edit was blocked by tool safety; **no source change applied from that attempt**.

## User-visible response

Tiến độ 49/55 (33 CI_PASS, 4 INDEX_PASS, 12 LIVE_PASS), còn 6 tiêu chí. Đã kiểm tra và xác nhận WordPress xử lý lại đủ 5 bài PDF lớn: 82428, 82564, 82560, 82529, 82562; mỗi bài vẫn còn tài liệu chờ OCR. Ba liên kết PDF nhỏ bị loại ở bước nhận diện URL, chưa khắc phục. Đã cập nhật checkpoint Astro (commits 4113c9f, 9857175), cho chạy lại đúng shard OCR số 0 trên pipeline có sẵn. OCR đang chạy, chưa có bằng chứng chỉ mục hoàn tất nên không thay đổi ma trận nghiệm thu. Hai bước kế: đợi kết quả thực của shard này qua GitHub Actions, sửa parser có kiểm thử sau khi xác minh dạng URL lỗi, đối chiếu đủ 403 PDF và các gate cuối.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: PARTIAL — chưa hoàn tất
