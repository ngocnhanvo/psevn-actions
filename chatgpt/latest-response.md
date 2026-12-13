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
