# PSE RAG v7 — canonical latest response — 2026-12-14 after 23:22 Asia/Ho_Chi_Minh

## Most recent verified delta after response draft — 2026-12-14

- Canonical Astro checkpoint updated to commit [6c923e9](https://github.com/ngocnhanvo/psevn-astro/commit/6c923e98b7da5bb5608753d734325a2b7ce29e9c) including live PDF/profile evidence and actual GitHub runner blockers.
- Original SHA OCR workflow #49331719406 shard3 independent manual rerun finished SUCCESS; then shard0 job 151810334193 was retriggered and accepted as new in-progress job **151812205041**. Do not start other same-workflow shard reruns concurrently: GitHub rejects them with HTTP403. Continue with already authorized per-SHA private queue; do not change public files.
- Host FPM profiler read-only rerun #49333223582 job 151810037092 and full WP/index reconciliation #49320499791 job 151807018936 remain in progress at GitHub Actions container initialization, so **no new global PDF or FPM resource PASS**. Do not double-trigger them. Latest verified PSE index 11,280 VI chunks, prior 380/403 PDF link parity, 19 source empty exclusions. PHP publisher metric instrumentation release #49333107209 SUCCESS.

**PARTIAL — 49/55 MUST PASS; 6 TODO: RG2-001, RG2-002, RG2-014, RG2-037, RG2-046, RG2-055.** This is resume context, NOT acceptance proof; recheck HEAD, GitHub jobs and production. Original hourly automation ID 6b1edc69074481919d042de8d1dce509 exists. Do not duplicate. This file is logged in PSE Actions main; canonical matrix belongs to PSE Astro master.

## User-visible response consolidated across streamed answer

Tiếp tục nghiệm thu RAG v7 PSE — 14/12/2026. Tiến độ vẫn 49/55 PASS (33 CI_PASS, 4 INDEX_PASS, 12 LIVE_PASS), 6 TODO; không đánh dấu PASS chỉ vì OCR hay Cron thành công.

Shard OCR số 0 ở workflow #49307179201 job 151782421862 đã SUCCESS: 6 bản văn bản OCR SHA gốc, 2 PDF dài giữ checkpoint từng phần. Kiểm kê production #49320499791 lần rerun thành công ban đầu xác minh 877 nguồn WP published, 858 nguồn có parent indexed, 19 nguồn bỏ qua; 403 PDF có 380 indexed và 23 còn thiếu; tăng lên 10.774 chunks VI. 8/8 DOC, 7/7 TablePress indexed.

Đã tìm được nguyên nhân thực của ba PDF nhỏ: liên kết /api/files/wp-content/uploads/ thay vì /wp-content/uploads/. Bản sửa PHP ở commits c3105d1 và c1447ff giữ nguyên xác minh trusted host, original SHA, realpath và size budget; PHP+Astro source CI #49329205420 SUCCESS. Production guarded FTPS release #49329423346 SUCCESS: 2 installed, 4 matched, private rollback, hash readback, unauth history HTTP401, no Astro build. Ba nguồn 82410, 82548, 82777 đã được thực thi lại Cron có nonce, exact source-status readback và OCR queue ở #49330140596, #49330649218, #49331184188 SUCCESS; đây KHÔNG phải index PASS cho ba PDF.

Đợt bốn-shard OCR #49328767646 SUCCESS tạo 7 bản OCR SHA gốc và tiến triển các PDF dài; đợt #49331719406 bốn shard SUCCESS tạo thêm 3 transcript chuẩn và checkpoint các PDF dài 47/48/52/56 trang. Không có public/CMS writes. Sau đó một rerun riêng shard3 job 151810256380 được nhận, còn in progress; GitHub từ chối 3 rerun tiếp theo vì workflow đã chạy (HTTP403), không cố chạy chồng.

Page 79300 có 224 ký tự HTML nhưng 0 ký tự nội dung thực sau render và không shortcode; Page 80968 trống hoàn toàn, xác minh read-only #49331910738 SUCCESS. Cùng 17 empty-body posts và 0 missing lang / 0 stale, 19 parent exclusions đều có nguyên nhân quan sát được.

Read-only hosting #49333223582 first attempt SUCCESS nhận active v7 VI **11.280 chunks**, PHP8.3.37 FPM memory_limit=256M, time_limit=30s; sample resource thực chưa được ghi trước lần phát hành telemetry. PHP runner copy benchmark #49309210284 attempt3 SUCCESS với 11.081 chunks: peak 250,5MiB/256MiB, load+search p50 349,806ms, p95 357,722ms, algorithm-only p50 10,271ms p95 19,018ms; buffer-release A/B -2MiB (worse). ĐÂY KHÔNG PHẢI số đo FPM. Không bật compact BM25 writer hoặc full 877-source rebuild khi chưa xác minh an toàn.

Đã bổ sung nguồn đo actual incremental PHP publisher duration and peak request bytes vào private health.json qua PHP master commits 51bbc41 + f5cd3c6, source CI #49332911204 both PASS, production guarded FTP release #49333107209 SUCCESS: 1 PHP file installed, 5 matched, rollback hash readback PASS, history 401, no Astro build. Current read-only hosting rerun #49333223582 job 151810037092 pending Initialize containers; need real publisher sample after first actual Cron publish.

Checkpoint canonical Astro master updated to commit a26e1e249230dd2da5a6c2a6e4aed6ad6de4af61. Latest Actions main before this logging commit bf7077d89110a132b39573f3985adbf0110e2fac. User task 55/55 is NOT finished.

## Exact in-flight follow-ups

- Read-only authoritative WP/index inventory #49320499791 latest rerun job 151807018936 was still in progress at Initialize containers; once terminal check 403 PDF links, 19 parent reasons and OCR queue owner SHA matching, then consider RG2-002 independently from RG2-001.
- Read-only private FPM host sample #49333223582 job 151810037092 is in progress; read RG2_046_PUBLISHER_REAL_PHP_SAMPLE, distinguish real incremental publisher vs complete first-time builder. Do NOT mark RG2-046 without full evidence.
- Rerun original-SHA long-PDF OCR shard 3 #49331719406 job 151810256380 in progress; allow no overlapping shard jobs, continue resuming if remaining authenticated SHA manifest backlog after terminal.
- Additional gates still unsolved: RG2-014 PDF complete real page order/table numeric columns, RG2-037 true absent versus NOT_INDEXED/EXTRACT_FAILED/RETRIEVAL_ERROR safe LIVE response, RG2-046 PHP-FPM full publisher/memory and 256M safe compact output, RG2-055 final 55/55 independent CI+INDEX+LIVE.
- All repo writes: PSE Astro master / PSE PHP master / PSE Actions main only; source gateway bypass, code mode auto-build. No arbitrary production content mutation and no full rebuild without memory preflight.

## Intended final user-visible close

Đã nghiệm thu thêm tiến độ OCR, sửa thành công ba liên kết PDF proxy, đưa PHP lên production bằng rollback, đối chiếu 19 parent rỗng, và có số đo benchmark 250,5MiB sát giới hạn 256MiB. Chỉ mục production hiện 11.280 chunks. Ba job đang chờ kết quả là kiểm kê 403 PDF, đọc resource PHP-FPM sau phát hành và OCR PDF dài. Chưa thể báo 55/55; ma trận vẫn 49/55. Checkpoint đã lưu ở Astro a26e1e2, hành động tiếp nối không cần tạo thêm automation.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: PARTIAL — chưa hoàn tất
