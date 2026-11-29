# PSE — SSR latency response, 2026-11-29 (Asia/Ho_Chi_Minh)

Project: pse.vn
Repository: ngocnhanvo/psevn-actions
Branch: main
Source frontend: ngocnhanvo/psevn-astro/master (read-only)
Source backend: ngocnhanvo/psevn-php/master (read-only)
Actions: https://github.com/ngocnhanvo/psevn-actions/actions/runs/46209258003 and https://github.com/ngocnhanvo/psevn-actions/actions/runs/46209431804 (both SUCCESS)
Checkpoint: https://github.com/ngocnhanvo/psevn-actions/blob/main/docs/checkpoints/PSE_SSR_LATENCY_2026-11-29.md
Frontend/WordPress changed: NONE

## Toàn bộ nội dung phản hồi dự định gửi (gộp các phần đã phát)

## Kết quả kiểm tra SSR — PSE.vn

Mình đã kiểm tra mã nguồn `psevn-astro/master` và các báo cáo hiệu năng trước đây. **Cảm giác chậm của bạn có cơ sở**, đặc biệt ở trang tin tức.

### Những nguyên nhân đã xác định

| Nhóm trang | Nguyên nhân | Mức ảnh hưởng dự kiến |
|---|---|---|
| Tin tức theo danh mục | Phải chờ WordPress API lấy danh mục và metadata, sau đó mới lấy bài viết | Cao |
| Chi tiết bài viết | API lấy bài chính, bài liên quan, bài trước/sau và dữ liệu đa ngôn ngữ | Cao |
| Tìm kiếm | Gọi WordPress tìm kiếm trực tiếp, không có cache kết quả tại Astro | Trung bình–cao |
| Danh sách/chi tiết sản phẩm | Đọc và giải mã JSON sản phẩm mỗi request SSR | Cần đo thêm |

Ngoài ra, `getCacheData()` đang đọc cả `cms-common.json` và `cms-products.json` cho các request SSR thông thường. Các trang tin tức không trực tiếp cần toàn bộ danh sách sản phẩm nhưng vẫn chịu chi phí đọc và phân tích dữ liệu này.

**Điểm quan trọng:** không cần chuyển tin tức sang SSG để chữa chậm. Nên giữ SSR để dữ liệu luôn mới, đồng thời tối ưu số lần gọi API, xử lý dữ liệu và cache theo đúng kiến trúc hiện tại.

### Số liệu thực tế mới nhất — 29/11/2026

Workflow production [#46209258003](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46209258003) SUCCESS. TTFB là thời gian đến phản hồi đầu tiên, không gồm tải tài nguyên trình duyệt.

TTFB đại diện từ bài audit: Tin tổng hợp 5,48 giây; toàn bộ tin tức 3,4 giây; thông tin thị trường 4,75 giây; báo cáo thường niên 4,57 giây; thông tin cổ đông 5,01 giây; API danh mục WP 2,91 giây; API 12 bài viết WP 2,76 giây. Giá trị đại diện là trung bình hai lần khi có đủ mẫu.

**Kết luận từ số đo:** riêng WordPress REST API đã tiêu tốn khoảng 2–3 giây. Do đó, nút thắt chính của nhóm trang tin tức hiện tại nằm ở chuỗi truy vấn WordPress trong quá trình SSR, không chỉ ở CSS hay JavaScript.

### Kết quả đối chiếu các loại trang SSR

Workflow [#46209431804](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46209431804) SUCCESS, 20/20 HTTP 200.

| Trang | TTFB lần 1 | TTFB lần 2 |
|---|---:|---:|
| Trang chủ tĩnh | 1,94 giây | 0,75 giây |
| SSR sản phẩm | 0,79 giây | 0,78 giây |
| SSR danh mục sản phẩm | 0,77 giây | 0,76 giây |
| SSR toàn bộ tin tức | 13,02 giây | 2,72 giây |
| SSR danh mục tin tức | 4,15 giây | 5,98 giây |
| SSR chi tiết bài viết | 8,40 giây | 3,15 giây |
| SSR tìm kiếm | 4,52 giây | 5,45 giây |

**Phát hiện quan trọng nhất:** SSR sản phẩm vẫn phản hồi khá nhanh và ổn định. Vấn đề tập trung ở các trang phải gọi WordPress trực tiếp. Đặc biệt, trang tin tức có trường hợp mất đến 13 giây, còn API tìm kiếm WordPress tự nó mất 4,38–4,53 giây. Số đo từ GitHub Actions runner, không phải mạng tại máy người dùng.

### Chẩn đoán nguyên nhân và hướng xử lý

**Nút thắt chính là WordPress API, không phải bản thân cơ chế SSR của Astro.** Trang sản phẩm dựng từ JSON cục bộ đạt 0,76–0,79 giây, còn trang tin tức, chi tiết và tìm kiếm phải chờ backend từ vài giây và có đột biến.

Ở tin tức danh mục, Astro cần dữ liệu danh mục + SEO và bài viết qua các chặng phụ thuộc nhau; chi tiết bài viết cần endpoint lấy bài liên quan/điều hướng. API tìm kiếm WordPress dùng `LIKE '%từ_khóa%'` trên nhiều cột nội dung và đếm kết quả phân trang, có thể tốn chi phí SQL nhưng **chưa thể khẳng định SQL là thủ phạm** nếu chưa đo thời gian riêng của PHP bootstrap và query.

**Ưu tiên tiếp theo:** thêm đo `Server-Timing`/PHP query theo từng request để phân tách WP bootstrap, REST callback, SQL, Node SSR; sau đó giảm gọi API trùng và tận dụng cache/revalidation có invalidation đúng khi nội dung đổi. Riêng 120ms điều hướng trước `window.location.assign` và lớp loading che màn hình cũng làm cảm giác chậm thêm, nhưng chỉ là nguyên nhân phụ. Giữ SSR, SEO và tính cập nhật bài viết; không tắt plugin hay thay DB index khi thiếu profiling.

Đã hoàn thành đo và lưu báo cáo ở [checkpoint SSR 29/11](https://github.com/ngocnhanvo/psevn-actions/blob/main/docs/checkpoints/PSE_SSR_LATENCY_2026-11-29.md). **Chưa thay đổi hoặc deploy mã Astro/PHP trên production.**

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — hoàn tất
