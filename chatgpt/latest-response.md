# PSE — WordPress Admin quản lý LLM (2026-12-13, Asia/Ho_Chi_Minh)

Project: pse.vn. Target PHP `ngocnhanvo/psevn-php@master` SHA `0bcf0ee750eb4f95c9139d07ccccf8ee5b7cc074`. Frontend PSE Astro docs HEAD `19aa16faa6cf766afc244389cbe51864fbe08b82`. PSE Actions `main`.

## Phản hồi cuối gửi người dùng

**Đã đưa quản lý LLM từ ESC sang WordPress PSE và kích hoạt thành công.**

- Mở [LLM của PSE Agent](https://admin.pse.vn/wp-admin/tools.php?page=pse-agent-llm) trong **WordPress Admin → Công cụ** để thêm/sửa model, thay API key, sắp xếp ưu tiên độc lập **Tiếp nhận** và **Phản hồi**, hoặc quay về cấu hình cũ.
- Đã nhập **5 model hiện có** từ cơ chế cấu hình WordPress sang kho mã hóa riêng ngoài `public_html` và **kích hoạt cả hai hàng ưu tiên (5/5)**. `wp-config.php` giữ nguyên để dự phòng, nhưng **không còn là cấu hình đang được ưu tiên**.
- Chỉ tài khoản có quyền `manage_options` mới quản lý. API key không hiện lại trên màn hình, không lưu trong WordPress database.
- Đã hỗ trợ thêm các nhà cung cấp PSE đang có và OpenAI (chỉ sử dụng khi chủ động thêm key/chọn model). Không cài Docker, Python, vector database hay dịch vụ nặng, không build Astro.

**Kiểm chứng:** [CI #49031069932](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49031069932) PASS; [FTPS production #49031117013](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49031117013) SUCCESS, 7/7 file khớp hash; [nhập cấu hình #49031474209](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49031474209) SUCCESS, 5 model; [đọc lại Admin production #49031599378](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49031599378) PASS `active=true`, `profiles=5`. API lịch sử không xác thực vẫn bị chặn.

**Lưu ý:** giới hạn quota/rate limit ở các provider và kiểm thử hồi quy chatbox RAG trước đây là vấn đề riêng, không được coi là đã xử lý chỉ nhờ màn hình quản lý LLM. Không có chi phí dịch vụ mới; chi phí gọi API có thể tăng nếu tự chọn model trả phí.

Checkpoint: [PSE_MANAGED_LLM_ADMIN_2026-12-13](https://github.com/ngocnhanvo/psevn-actions/blob/main/docs/checkpoints/PSE_MANAGED_LLM_ADMIN_2026-12-13.md)

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — hoàn tất
