# PSE.vn — đối chiếu thời gian chuẩn bị source với ESC
Date: 2026-12-04 Asia/Ho_Chi_Minh
Project: pse.vn
Repository: ngocnhanvo/psevn-actions
Branch: main
Status: SAVED — source comparison only, no deployment

## Phản hồi gửi người dùng

Tui đã đối chiếu source của cả ESC và PSE. **PSE có thêm bước chuẩn bị mà ESC không có**, nhưng bảng so sánh trước của tui cũng chưa dùng hai mốc đo tương đương.

## Vì sao PSE mất khoảng 7,9 giây?

| Công việc | ESC.vn | PSE.vn |
|---|---|---|
| WordPress tiếp nhận, VPS nhận lệnh | Có | Có |
| Lấy source Astro từ GitHub | Có | Có |
| Tải và xác minh repository Actions điều khiển phát hành | Không thực hiện riêng mỗi build | **Có, mỗi build** |
| Gọi script chuẩn bị source | Trong một luồng build | **Một lượt riêng trước preflight** |
| Gọi script để biên dịch Astro | Có | Có |
| Chờ khóa khi có build khác | Có | Có, thêm khóa dùng chung |

Điểm khác biệt quan trọng nằm trong `pse-production.py`:

1. PSE chạy `checkout_actions()` để `git fetch`, `reset` repository `psevn-actions` về commit đã duyệt.
2. Sau đó gọi `site-build.sh` với `PREPARE_SOURCE_ONLY=true` để chuẩn bị và xác minh source Astro.
3. Chạy preflight rồi mới gọi `site-build.sh` lần nữa để biên dịch.

ESC không có lượt checkout repository Actions riêng trong đường build trực tiếp. **PSE không build Astro hai lần**, nhưng phải khởi tạo script và xác minh môi trường thêm một lượt.

## So lại thời gian cho đúng

| Mốc đo | Thời gian |
|---|---:|
| ESC — riêng Git và gắn cache | 2,6–3,2 giây |
| ESC — từ khi bắt đầu script build đến lúc biên dịch Vite | 6,4–7,7 giây |
| PSE — từ WordPress nhận yêu cầu đến khi báo chuẩn bị xong source | ~7,9 giây |

Như vậy, không thể lấy 7,9 trừ 3,2 rồi kết luận PSE đang lãng phí 4,7 giây. Các mốc này đo những phần khác nhau.

**Kết luận từ source:** PSE đang có overhead bổ sung do checkout controller và tách bước chuẩn bị source. Đây là phần đáng tối ưu, nhưng chưa có số đo riêng từng thao tác để xác định nó thực sự tốn bao nhiêu giây.

**Hướng xử lý:** Đo riêng thời gian nhận lệnh, lấy controller, chuẩn bị source và chờ khóa. Nếu checkout controller chiếm nhiều thời gian, có thể xem xét tái sử dụng bản đã pin SHA và kiểm chứng hash trước khi dùng, thay vì fetch lại không cần thiết. Không được bỏ xác minh SHA hay chữ ký phát hành chỉ để tiết kiệm vài giây. Lượt kiểm tra này **chưa chỉnh source hoặc chạy build mới**.

Nguồn: [Source PSE trực tiếp](https://github.com/webnvnesc/vps-buildweb/blob/main/scripts/pse-production.py), [source ESC trực tiếp](https://github.com/webnvnesc/vps-buildweb/blob/main/scripts/esc-direct-worker.py) và [log ESC](https://github.com/webnvnesc/vps-buildweb/actions/runs/46839917638).

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — hoàn tất
