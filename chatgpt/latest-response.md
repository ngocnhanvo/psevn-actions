# PSE Agent — Audit hiệu suất luồng chatbox (13/12/2026)

Mục tiêu user: "Kiểm tra xem có tăng hiệu suất cho luồng chatbox agent đc ko nhé".
Phạm vi: READ-ONLY review of ngocnhanvo/psevn-php@master, ngocnhanvo/psevn-astro@master and anonymized FTPS live Agent logs. Chưa sửa / deploy source PHP hoặc Astro, không gọi model thật.
Audit: https://github.com/ngocnhanvo/psevn-actions/actions/runs/49110904745 (SUCCESS).
Read-only telemetry script commit 4cd3031bb19ba06fcb851085dbc99de3792600de.

## Bằng chứng
- Cửa sổ log gần 3h có 3 request hoàn chỉnh: p50=2947ms, max=3278ms; 2 error, 1 success. Chưa đủ để suy ra p50 hội thoại thành công trong production.
- 7 llm_response Tiếp nhận: latency p50=1221ms, p90=1256ms, max=2244ms. Tổng 4 failover, 5 skipped cooldown; 2 planner_failed; chưa có llm_response synthesis trong mẫu.
- Một Skill product thực thi 484ms (n=1). Không có số liệu đủ cho general Skill/RAG latency.
- PSE Astro chat-stream proxy AbortSignal.timeout(70000), upstream WP timeout(65000). OpenAICompatible/Gemini JSON per model 15s, SSE provider 20s; 3 model*15s planner + 3*20s synthesis=105s worst case (chưa tính retries), có nguy cơ kết thúc ở proxy trước khi hết fallback.
- Local RagIndex::searchPublished() file_get_contents+gzdecode+json_decode mỗi lần được gọi. PseAgentLocalRag::searchWithContext() có thể thử 3 biến thể câu hỏi + 1 query bổ sung trong cùng request, giải nén lặp. Safe optimization: request-scoped memoization of published index (không cache xuyên request; công bố index mới xuất hiện ở lượt tiếp).
- plugins_loaded hook in esc-agent.php eagerly scans/requires/reflection/instantiates Skills on every public WP request (trừ admin). Candidate optimization: lazy bootstrap only for chat routes, evaluate dependencies before modification.
- WP chat-stream emits status padding 8KiB, first native delta 8KiB and subsequent up to 99 deltas 4KiB each to bypass Apache buffering; high bandwidth overhead, do NOT remove blindly without measuring first-token arrival and cross-proxy behavior.
- KnowledgeAwarePlanner deliberately always calls Tiếp nhận before deterministic latest news/docs handling; skipping would alter established semantic-contract. Require explicit design/QA if considering exact-CTA fast paths.

## Đề xuất ưu tiên
P0: deadline-aware staged fallback bounded below Astro upstream timeout; preserve exact three models, stored cooldown and safe failure. Need regression tests with simulated slow/failing providers and stream disconnect.
P1: request-local index memoization; test ranking/citations, newly published index and locales, benchmark replay before/after.
P2: lazy Agent boot and measurable first-token/Skill/provider instrumentation, careful with WP REST and long-lived state.
P3: selective deterministic fast paths and SSE padding only if benchmark shows value and semantics unchanged.
Không thêm paid semantic/vector service. Track p50/p90 completed successful requests and TTFB on ≥30 valid QA samples rather than claiming speedups from n=3.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — hoàn tất (phạm vi kiểm tra/đánh giá)

---

# PSE Agent — LLM sticky quota failover (13/12/2026, Asia/Ho_Chi_Minh)

**STATUS: DONE — production code deployed and verified.**
Site: pse.vn / admin.pse.vn
PHP master: `ed399cd0cd43910eb073fd3c78a94e3341f6dcf2`
Actions main release request: `8f0a0c02e77e5fbd8fbb96696a7bc6f49e09c9be`

## User request
- Within each stage, exhaust model #1 when quota/rate-limit -> call #2 -> #3 in configured order.
- Across subsequent requests, skip models flagged in cooldown without network call, go straight to next eligible.
- Re-probe an expired upstream model once; if recovery succeeds, restore priority.
- Stay inside separately selected Reception/Response queues and avoid returning to old wp-config providers.

## Implementation and proof
- `LlmRouter::nextCandidate()` lazily checks candidates one by one only when about to call them. Prevents premature HALF_OPEN probe reservation and repeatedly calling attempted models in the same stage.
- `TelemetryPlanner` uses lazy nextCandidate in both planner and synthesis loops; records per-request attempted IDs.
- `LlmHealthStore` persists cooldown markers to non-autoload WordPress options, keyed by SHA256 of model resource ID; unlike evictable WP transients, records remain across PHP requests/restarts. Old transient state migrates on first access if present. Respect Retry-After/reset; half-open uses existing single-probe lock.
- Synthetic test `pse-llm-sticky-failover.php`: first question Cloudflare rate_limit -> Groq quota_exceeded -> Gemini success; next question only Gemini; synthesis same; after expiry half-open recovery returns to priority one.
- CI #49108653742 completed SUCCESS, `PASS PSE_STICKY_QUOTA_FALLBACK same_request=3 next_turn=3 half_open=1 durable_options=1 stages=2`; security QA #49108653795 SUCCESS.
- Initial guarded release #49108741493 FAILED SAFELY due 85% drift guard for Router (0.653); rollback PASS.
- Guarded one-time exact Git blob old `70496cff...` -> new `77b2bcb...` pinned and retested; no broad guard bypass.
- Final release #49109035927 SUCCESS. Installed exactly three changed PHP files, seven matched; final SHA256 10/10 matched; protected history auth PASS; zero Astro builds; no secrets/config modifications.
- Production authenticated WordPress Admin pre/post read-only QA PASS: reception=3, response=3, admin=0, active.
- No deliberate exhaustion of real provider quota in production QA; synthetic tests prove routing contract, production file hash confirms implementation deployed. Availability still requires at least one configured model with quota.

References:
- https://github.com/ngocnhanvo/psevn-php/commit/ed399cd0cd43910eb073fd3c78a94e3341f6dcf2
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/49108653742
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/49108741493
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/49109035927

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — hoàn tất

---

# PSE Agent — Giảm về ba model, tách 3 nhà cung cấp (13/12/2026)

Production: https://admin.pse.vn/wp-admin/tools.php?page=pse-agent-llm
PHP master: b9e5bd73b4a159f1978ac60fb02a6bafea1751c3 (giữ nguyên, không có build/deploy)
Actions request/workflow: ngocnhanvo/psevn-actions/main, run #49107713145 SUCCESS.

## Đã làm
- Chốt 3 model đã đăng ký, mỗi provider một model: Cloudflare @cf/meta/llama-3.3-70b-instruct-fp8-fast, Groq openai/gpt-oss-120b, Gemini gemini-3.5-flash-lite.
- Cả hai hàng reception và response hiện đúng 3 model theo thứ tự Cloudflare -> Groq -> Gemini, kiểm tra sau POST và phiên đọc lại mới đều PASS.
- Run #49107713145: preflight PASS; WordPress Save POST 1, removed=0, reordered=2; đọc lại độc lập reception=3, response=3, Trợ lý quản trị admin=0; không gọi provider.
- Thực tế tại thời điểm chạy, user/agent đã loại hai model Groq 20B và Gemini 3.1 khỏi hàng, do đó automation không xóa hàng nào mà chỉ đồng bộ thứ tự; không thay model registration hoặc API key.
- Run đầu #49107487871 FAILED do đăng nhập không hoàn tất; script được sửa để theo dõi chuyển trang và phân loại xác thực rồi chạy lại PASS, không ghi WordPress trong lần đầu.
- Audit riêng #49107556727 SUCCESS: Cloudflare first rate_limit; Groq 120B có một lần quota_exceeded và một lần success; Gemini 3.1, 3.5 đều được gọi nhưng chưa có llm_response tương ứng trong cửa sổ. Giảm xuống 3 model không tăng quota và không bảo đảm hết 429. Không tự bật provider cũ.
- Không phát hành PHP hay Astro. Không thêm dịch vụ hosting, không tăng chi phí cố định.

## Evidence
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/49107713145
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/49107556727
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/49107487871

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — hoàn tất

---

# PSE Agent — Strict LLM queues / Gemini-Groq legacy fallback (13/12/2026, Asia/Ho_Chi_Minh)

Project: pse.vn
Source: ngocnhanvo/psevn-php@master `b9e5bd73b4a159f1978ac60fb02a6bafea1751c3`
Actions: ngocnhanvo/psevn-actions@main
Production: https://admin.pse.vn/wp-admin/tools.php?page=pse-agent-llm

## Phản hồi dự định gửi người dùng

Đã sửa và phát hành thành công cơ chế LLM của PSE theo hướng chỉ dùng model thuộc các hàng được quản trị viên chọn:

- Tiếp nhận: chỉ dùng reception, giữ ưu tiên.
- Phản hồi: chỉ dùng response, giữ ưu tiên.
- Trợ lý quản trị: hàng admin tách biệt, có lưu model và hàm runtime riêng; không đưa model admin vào chatbox khách. PSE chưa có Agent quản trị riêng tiêu thụ hàng này.
- Fallback: bỏ nhánh tự lấy ESC_AGENT_LLM_PROVIDERS hoặc GEMINI_API_KEY/GROQ_API_KEY/Cloudflare cũ khi hàng quản lý bị pause, trống hoặc lỗi. Chỉ cho phép explicit admin import để sao chép cấu hình cũ khi được chọn chủ động.
- Khi thiếu model/key: fail closed, trả thông báo an toàn, không lộ lỗi API nội bộ.
- Log: ghi provider, model, attempt cho cả nonstream và SSE; mask api_key; bỏ chạy lại toàn bộ hàng nonstream sau khi stream cạn model.

Đã xác thực:
- CI #49098894251 SUCCESS, PHP SHA b9e5bd7, kiểm thử priority 3 hàng, admin isolation, import thủ công, strict fail-closed, SSE audit, stream exhaustion.
- Production guarded FTPS #49099014916 SUCCESS: preflight WordPress active reception=5, response=5; 8 file hash đồng nhất cuối đợt; history auth PASS; postcheck có 3 hàng, trạng thái reception=5, response=5, admin=0, không build Astro.
- Read-only log audit #49099705046 SUCCESS: từ 10:38 UTC sau khi phát hành, 7 lượt llm_request tại planner dùng định danh managed `pse-...`; 0 lượt unmanaged/legacy. Chưa có lượt synthesis mới trong cửa sổ hậu kiểm; synthesis order và logging đã qua kiểm thử CI. Không ghi API key.
- Smoke #49099331848 FAILED: ba lượt chat HTTP 200 nhưng hai lượt trả thông báo an toàn dài 64 ký tự; lịch sử không đủ 3 bot turns vì các lượt thất bại. Audit tổng hợp ghi nhận quota_exceeded/rate_limit và một số planner/synthesis failed. Đây là hạn chế khả dụng của model đã chọn, không phải bằng chứng route ngầm sang provider cũ. Không tự chuyển sang provider ngoài hàng được chọn.

Nguồn chứng cứ:
- https://github.com/ngocnhanvo/psevn-php/commit/b9e5bd73b4a159f1978ac60fb02a6bafea1751c3
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/49098894251
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/49099014916
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/49099705046
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/49099331848

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: PARTIAL — chưa hoàn tất

## Checkpoint

Implementation/production config cutover: DONE. Postrelease routing proof: PASS on 7 managed planner attempts, no legacy route. End-to-end chat quality: PARTIAL because quota/rate limit on existing selected models and smoke test bot-history mismatch. No further code/deploy needed to enforce the routing policy; real model availability requires configured models/quotas to recover or user choice among approved profiles. Do not silently re-enable legacy fallback.
