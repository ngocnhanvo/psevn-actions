# PSE.vn — đồng bộ cơ chế VPS Direct Build theo ESC, checkpoint 04/12/2026

Date: 2026-12-04 Asia/Ho_Chi_Minh
Project: pse.vn
Repository: ngocnhanvo/psevn-actions
Branch: main
Source Astro: c7e1d3d5410ebf213617a9b14e30e7d07c899fae
Hub controller: ad96c7ba647fa81b36ff9230bf840a4cf1812b20
Status: PARTIAL — reused SHA-pinned controller PASS, complete pipeline parity not yet validated

## Phản hồi gửi người dùng

## Đã xác định phần cần đồng bộ với ESC

PSE và ESC đã dùng chung VPS Build Hub, cache Node/pnpm và các tối ưu biên dịch Astro. Tuy nhiên, **đường build production chưa giống nhau hoàn toàn**.

Khác biệt rõ nhất là ESC sử dụng controller đã chuẩn bị sẵn trên VPS, còn PSE vẫn `git fetch` repository `psevn-actions` theo commit cố định ở mỗi lượt build.

Tui đã chuyển PSE sang cơ chế **tái sử dụng controller đã xác minh**, chỉ tải lại khi commit được phê duyệt thay đổi hoặc bản lưu không hợp lệ. Vẫn giữ kiểm tra SHA, khóa build và các bước phát hành an toàn.

## Đã sửa và kiểm thử phần chuẩn bị source

Tui đã cập nhật `webnvnesc/vps-buildweb/main` để PSE tái sử dụng controller đã pin SHA, tương tự cách ESC sử dụng controller có sẵn.

Bộ **12 kiểm thử PSE PASS**, bao gồm bốn trường hợp mới: cache hợp lệ, thay đổi commit, source bị chỉnh sửa và workflow không khớp mã kiểm tra.

[Kiểm thử trên VPS — PASS](https://github.com/webnvnesc/vps-buildweb/actions/runs/47331747209)

Đây là cải tiến ở phần chuẩn bị trước build; chưa có số đo production mới để kết luận tổng thời gian đã ngang ESC.

## Kết quả nghiệm thu production

Tui đã đưa bản tối ưu controller vào VPS và chạy lại PSE qua nút Build Website của WordPress.

**Build, deploy và QA production đều PASS.**

| Chỉ số lượt mới | Kết quả |
|---|---:|
| Controller đã lưu đúng SHA | HIT |
| Cài đặt lại dependencies | 0 giây |
| Biên dịch Astro | 23 giây |
| Từ lúc source chuẩn bị xong đến khi worker ghi kết quả | 46,7 giây |
| API ký số WordPress ↔ VPS, một lượt probe | 1,09 giây |

[Build WordPress](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47332165194) · [Nghiệm thu VPS](https://github.com/webnvnesc/vps-buildweb/actions/runs/47332513342)

**Điểm quan trọng:** việc bỏ fetch controller khi không đổi commit đã hoạt động, nhưng **chưa chứng minh được tổng thời gian PSE giảm xuống ngang ESC**. Thời gian khởi động/nhận lệnh vẫn biến động, và PSE còn nhiều bước phát hành riêng.

## Những điểm chưa thể coi là giống ESC hoàn toàn

Lượt mới nhất cho thấy từ lúc WordPress báo đã tiếp nhận build đến khi source sẵn sàng mất khoảng **17 giây**. Riêng từ lúc xác minh controller cache HIT đến lúc source sẵn sàng là **3,28 giây**. Vì vậy không thể quy toàn bộ thời gian đầu cho Git hay controller; phần còn lại gồm nhận lệnh, worker và chuẩn bị trước mốc cache, chưa được tách chi tiết.

Phần cần xử lý tiếp để đồng bộ sâu hơn là **preflight/luồng chuẩn bị source, đóng gói staging và kích hoạt nội dung trên hosting**. ESC dùng staging hardlink để tiết kiệm sao chép trên VPS; PSE còn phải giữ quy tắc sitemap/ảnh theo WordPress, signed delta, rollback và QA riêng. PSE cũng khôi phục hàng trăm ảnh đã tái sử dụng mỗi lượt, nên không thể lấy thời gian ESC làm cam kết cho PSE.

Tui **chưa chuyển nguyên xi phần đóng gói/khôi phục ảnh** hoặc thay đổi PHP activator khi chưa có phép kiểm thử A/B và kiểm tra an toàn rollback. Đó là phần còn dở, nên chưa báo PSE đã giống ESC hoàn toàn.

Mã đã cập nhật: [Controller cache](https://github.com/webnvnesc/vps-buildweb/commit/d0b71ded0259da43e65f254fbaaeee1ea31e3d38) · [Kiểm thử hồi quy](https://github.com/webnvnesc/vps-buildweb/commit/b3fdf8c5a4d8b75300a3fb50ab2dc8a223367db6).

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: PARTIAL — chưa hoàn tất
