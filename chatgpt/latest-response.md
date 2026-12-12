# PSE Agent public chatbox ESC UX parity + harness — checkpoint 2026-12-12

## Đã thực hiện

- Đối chiếu ESC public chatbox `escvn-astro/src/astro/components/Tool/ContactWidget.astro` và ESC PHP streaming, với PSE Astro/PHP HEAD. Đọc quy tắc `ngocnhanvo/knowledge@main` và `llm-operating-rules@main`.
- Cập nhật **ngocnhanvo/psevn-astro@master**: multiline auto-grow textarea, Enter/Shift+Enter, 3 câu hỏi gợi ý PSE, sao chép phản hồi/hội thoại, drag/resize chat trên desktop, tôn trọng người dùng cuộn đọc, mobile, SSE **trạng thái + kết quả cuối**, giữ same-origin/cookie bảo mật, PSE RAG/Planner, history và lazy-zero-load.
- Tạo harness tại `docs/pse-agent-harness/` gồm README, PRODUCT_SPEC, ARCHITECTURE, FEATURE_MATRIX, TEST_PLAN, checkpoints/CURRENT. Đã liên kết bắt buộc từ `psevn-astro/AGENTS.md`.
- Tạo `psevn-actions/.github/workflows/pse-agent-public-parity-ci.yml` chạy source-only QA: [run #49001375428](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49001375428) **SUCCESS**, 5 Vitest suites / 24 tests PASS, 4 TypeScript files parse PASS, source Astro SHA `8d2e5d44bf40d605c580ad82adcc6493a51dd8b1`.
- Kích hoạt đúng WordPress Build Website hiện hữu (VPS worker) qua marker `.pse-wordpress-build-request`: [run #49001562751](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49001562751) **SUCCESS**, WP xác nhận “VPS đã tiếp nhận yêu cầu build PSE”; source release request Astro SHA `4a82e5b78cf19ccb4483d24b8bd06a6bb5165a65`. Không dùng workflow rollback `pse-production-deploy.yml`; không tạo pipeline deploy thay thế.
- Mở rộng real production Playwright `scripts/pse-agent-browser-live-qa.mjs`. [run #49001748752](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49001748752) **SUCCESS**: website đang phục vụ trải nghiệm mới. PASS real PSE reply, SSE, starter chips, textarea multiline, copy clipboard, desktop pointer drag/resize, cross-route session/history, clear/readback, secure HttpOnly SameSite Lax cookie, no pre-click Agent API, instant/history skeleton, mobile 390px, Escape, no browser errors.
- PSE PHP backend unchanged, currently SHA `722b7c56d9f46949461bc8daebfd8ceba7b3fe06`. PSE Astro HEAD sau các chỉnh sửa **harness documentation only** là `37d05176ea5a7cb856e80df9f1d259f63c42f936`; không coi các commit tài liệu sau phát hành là đã build.

## Chưa hoàn tất và nguyên nhân

- PUB-014 **true model token streaming** chưa có: PSE PHP Agent/Planner hiện lấy LLM JSON complete, SSE frontend hiện chỉ thực sự gửi progress và final reply, không giả lập delta. PHP Agent còn có bước chuẩn hóa, lọc câu trả lời liên-tenant trước khi lưu/trả; phải thiết kế streaming không làm lộ kết quả chưa qua guard. Cần kiến trúc/kiểm thử provider streaming/fallback/guard/Abort/cancel trước khi thay PHP production.
- PUB-015: audit độc lập đầy đủ TablePress/RAG/citation vẫn TODO.
- Feature matrix ghi chính xác các edge-case QA chỉ kiểm tra một phần: auto-height/IME, manual scroll khi response đến, clamp ở sát mép, full mobile a11y, adversarial Markdown/URL.

## Trạng thái & bước tiếp theo

Frontend public UX chủ yếu đã CODED + CI_PASS + LIVE_QA_PASS trên PSE production; không báo *full ESC parity* vì token stream + RAG audit và edge cases còn thiếu. Checkpoint luôn ở `ngocnhanvo/psevn-astro/master/docs/pse-agent-harness/checkpoints/CURRENT.md` và matrix ở `FEATURE_MATRIX.md`. Tiếp tục bằng đọc hai file này, HEAD mới nhất, không làm lại các commit/build/test đã PASS. Không tự chỉnh WordPress pipeline, bí mật hoặc dữ liệu nội dung khách.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: PARTIAL — chưa hoàn tất
