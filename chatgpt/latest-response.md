# PSE.vn — điều tra Product Categories

Ngày: 2026-12-04 (Asia/Ho_Chi_Minh)
Project: pse.vn
Repository: ngocnhanvo/psevn-actions
Branch: main
Status: PARTIAL — Đã định vị độ trễ WordPress nhưng chưa đo riêng PHP bootstrap giai đoạn nào

## Phản hồi gửi người dùng

## Kết quả điều tra Product Categories — PSE.vn

Tui đã kiểm tra trực tiếp source Astro/PHP, cache trên VPS, log ba lượt build và đo các API WordPress ngay từ VPS.

| Kiểm tra | Kết quả |
|---|---:|
| Astro Product Categories — ba lượt build | 1,243s / 1,901s / **5,576s** |
| Số danh mục thực tế | 10 |
| Danh mục có thay đổi | 0 |
| Cơ chế cập nhật | **logs + persistent cache**, không tải toàn bộ |
| API category logs, lần 1 | **2,408s** — HTTP 200, dữ liệu `[]` (2 byte) |
| API category logs, lần 2 | **2,472s** — HTTP 200, dữ liệu `[]` (2 byte) |
| API page logs | 2,041s — `[]` |
| API đầy đủ 10 danh mục | 2,102s — 18,578 byte |

**Kết luận:** Nút thắt chính ở **WordPress/PHP xử lý request**, không phải Astro tạo cây danh mục. Ngay cả endpoint không có thay đổi cũng mất khoảng 2,4 giây. Endpoint Product Categories vẫn tải nhóm plugin phục vụ WooCommerce và GitHub Trigger. Mốc 5,576 giây còn chứa phần biến động khi build gọi nhiều API song song; chưa có profiler đủ chi tiết để khẳng định riêng CPU, PHP-FPM hay HDD gây ra phần tăng thêm.

Cache hiện tại **hợp lệ**, có 10 danh mục và đúng phiên bản; không có lỗi bắt buộc full refresh. Không nên tắt API log hoặc dùng cache vĩnh viễn vì sẽ bỏ sót thay đổi danh mục.

Tui đã gỡ phép thử HTTP tạm khỏi mã quản lý VPS sau khi đo, giữ chức năng đọc thống kê từ journal. **Không sửa dữ liệu WordPress, không kích hoạt build mới.**

Bằng chứng: [Đọc log #47338056185](https://github.com/webnvnesc/vps-buildweb/actions/runs/47338056185) · [Đo trực tiếp #47338234240](https://github.com/webnvnesc/vps-buildweb/actions/runs/47338234240) · [Checkpoint](https://github.com/webnvnesc/vps-buildweb/commit/24a4268046d0c8887c442994781e47a53beb8ac9).

Hướng xử lý tiếp là đo chi tiết bootstrap WordPress cho route `get-product-category-logs`, rồi tối ưu đường trả `[]` mà vẫn bảo toàn các trường hợp thay đổi/xóa danh mục và dữ liệu SEO.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: PARTIAL — chưa hoàn tất
