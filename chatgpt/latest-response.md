# Kiểm tra thứ tự LLM PSE — 13/12/2026 (Asia/Ho_Chi_Minh)

Project: pse.vn
Source: ngocnhanvo/psevn-php@master 93aebdf6349cb11c9fa9f1d4fd0b95404f918eaa
Actions: ngocnhanvo/psevn-actions@main
Phạm vi: phân tích source, chưa sửa PHP, chưa deploy, chưa xác minh cấu hình bí mật trên WordPress production.

## Phản hồi dự định gửi

**Chưa đúng hoàn toàn.** PSE có quản lý LLM, nhưng vẫn có đường quay về Gemini/Groq trong wp-config.php nếu hàng quản lý chưa active hoặc đọc cấu hình mã hóa thất bại.

- Tiếp nhận: đúng thứ tự đã chọn khi managed config active và hợp lệ, dùng planner_priority.
- Phản hồi: đúng thứ tự đã chọn khi managed config active và hợp lệ, dùng synthesis_priority.
- Trợ lý quản trị: module PSE chỉ định nghĩa hai hàng reception/response; không có hàng riêng thứ ba.
- Fallback: chỉ giới hạn trong hàng được chọn nếu managed active. Nếu pause/queue rỗng/managed lỗi, LlmProviderConfig vẫn fallback sang ESC_AGENT_LLM_PROVIDERS hoặc GEMINI_API_KEY/GROQ_API_KEY (và Cloudflare legacy).
- Khi thiếu cấu hình: client có thông báo lỗi an toàn; nhưng việc tự gọi model legacy là không đúng yêu cầu strict fail closed.
- Nhật ký: llm_request/llm_response ghi provider/model/attempt, lọc api_key; tuy nhiên phản hồi SSE native dùng ProviderSseTransport trực tiếp nên nhánh này thiếu log llm_request/llm_response tương ứng. Có thể có các sự kiện failover/cooldown riêng.
- Planner.php còn mã Groq/Gemini trực tiếp, nhưng luồng chat bình thường khởi tạo KnowledgeAwarePlanner → TelemetryPlanner nên không được coi riêng đoạn mã đó là bằng chứng nó đang được gọi khi managed hợp lệ.

Kết luận: Nếu PSE đã lưu và kích hoạt đủ 2 hàng, không trộn model cũ trong luồng chính. Chưa kiểm tra được trạng thái active thực tế trên production vì cấu hình này nằm trong kho key mã hóa có quyền quản trị. Cần sửa fail-closed, tách hàng trợ lý quản trị nếu có agent quản trị tương ứng, và bổ sung log SSE; sau đó kiểm thử hội thoại thực tế.

Nguồn:
- https://github.com/ngocnhanvo/psevn-php/blob/master/wp-content/mu-plugins/pse-ai-llm-manager.php
- https://github.com/ngocnhanvo/psevn-php/blob/master/wp-content/mu-plugins/esc-agent/src/Core/LlmProviderConfig.php
- https://github.com/ngocnhanvo/psevn-php/blob/master/wp-content/mu-plugins/esc-agent/src/Core/TelemetryPlanner.php
- https://github.com/ngocnhanvo/psevn-php/blob/master/wp-content/mu-plugins/esc-agent/src/Core/EscAgentLogger.php

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — hoàn tất kiểm tra source (chưa khắc phục cấu hình)
