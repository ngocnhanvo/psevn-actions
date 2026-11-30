# PSE — Local RAG copied from ESC.vn, production release

Date: 2026-12-01 Asia/Ho_Chi_Minh
Project: pse.vn
Repository: ngocnhanvo/psevn-actions
Branch: main
PHP production: 47eaa90b95df1253c0d22954819f7daf88e76aa5
Astro production: 2bed03cdd6d2594d1011efde288771d9e5fb9e9b
Checkpoint: docs/checkpoints/PSE_RAG_2026-12-01.md

## Phản hồi gửi người dùng

Đã triển khai RAG miễn phí dựa trên BM25 giống ESC.vn cho chatbox PSE.
Giữ nguyên Knowledge/Skill hiện tại và thêm RAG cục bộ chỉ khi Skill
không tìm được bằng chứng; chỉ mục nén được xây dựng theo lô bằng WP-Cron,
không gọi embedding API và không quét MySQL trong đường tìm kiếm RAG.
Dữ liệu chỉ gồm nguồn WordPress đã xuất bản, phân tách bằng ACF
`product_lang`, chặn tài liệu draft, nguồn ngoài và suy luận tồn kho hiện tại.

**Phát hành và kiểm thử:**
- PHP code: [commit 47eaa90](https://github.com/ngocnhanvo/psevn-php/commit/47eaa90b95df1253c0d22954819f7daf88e76aa5)
- Astro code: [commit 2bed03c](https://github.com/ngocnhanvo/psevn-astro/commit/2bed03cdd6d2594d1011efde288771d9e5fb9e9b)
- [Source QA PASS](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46496893331)
- [WordPress FTPS 3/3 PASS](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46497363472) with private rollback and unauthenticated history HTTP 401.
- [Astro production build/deploy PASS](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46458376015) attempt 2, checked out Astro master SHA 2bed03c.
- [SSR postdeploy PASS](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46498139768) and [homepage/search PASS](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46498139767).
- [Synthetic production Playwright PASS](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46498180744): valid vi/en locale transfer and invalid locale HTTP 400, no real LLM.
- [Private index QA PASS](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46499279843): **120 public documents, 262 Vietnamese text chunks**, gzip index present outside WordPress webroot and verified. No English source indexed yet. Earlier index QA [run 46497637136](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46497637136) had actually discovered the same READY state but exited non-zero due to a QA Python exception-handler bug. The harness was fixed and rerun passed.

**Giới hạn còn lại:** WordPress batch scan processed at least 875 candidates,
but only 120 qualified for the file-backed RAG index. Missing source ACF language
and/or empty content/other filtering can explain this; precise breakdown has not
been audited, so don't overstate the reason or claim whole-site coverage. Existing
Knowledge/ESC Table retrieval still has priority and remains unchanged. Need a
separate read-only audit of skipped IDs/reasons and authorized source-data repair
before full VI/EN RAG parity can be claimed.

[Checkpoint](https://github.com/ngocnhanvo/psevn-actions/blob/main/docs/checkpoints/PSE_RAG_2026-12-01.md)

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: PARTIAL — chưa hoàn tất
