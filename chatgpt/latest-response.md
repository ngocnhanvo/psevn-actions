# PSE.vn — tối ưu SSR tiết kiệm I/O trên VPS HDD

Date: 2026-12-04 Asia/Ho_Chi_Minh
Project: pse.vn
Repository: ngocnhanvo/psevn-actions
Branch: main
Astro source master: ed472ee8c5533b18baf2de4c3a54524a96ac9326
Checkpoint: docs/checkpoints/PSE_WP_SSR_LATENCY_2026-12-04.md

## Phản hồi gửi người dùng

## Đã tối ưu và triển khai production PSE.vn

Tui đã sửa luồng SSR để **không đọc và phân tích file `cms-products.json`** mỗi lần mở **danh sách tin tức, bài viết chi tiết và trang tìm kiếm bài viết**. Ba route này không cần dữ liệu sản phẩm, trong khi VPS dùng HDD nên thao tác đọc/parse thừa cần loại bỏ. Trang sản phẩm và cơ chế SSR, SEO, cache hiện có được giữ nguyên.

- **Source:** [Astro master `ed472ee8`](https://github.com/ngocnhanvo/psevn-astro/commit/ed472ee8c5533b18baf2de4c3a54524a96ac9326).
- **Kiểm thử:** [CI #47301780312](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47301780312) PASS **160/160 bộ test**, bao gồm kiểm thử xác nhận route tin không mở file sản phẩm.
- **Triển khai:** [WordPress Build Website #47301955233](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47301955233) PASS; trạng thái WordPress Admin được xác minh độc lập: **VPS đã build, deploy và kiểm tra production thành công**, không còn build đang chạy.

### TTFB sau tối ưu

| Chỉ số | Trước tối ưu I/O | Sau tối ưu I/O |
|---|---:|---:|
| SSR Tin tổng hợp, p50 | 3,42 giây | **2,99 giây** |
| SSR Tin tổng hợp, p95 | 4,20 giây | **3,79 giây** |
| SSR Tìm kiếm, p50 | Chưa có mốc tương đương | **2,56 giây** |

Bộ [đo production #47302369471, attempt 2](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47302369471/attempts/2) **PASS 60/60 HTTP 200**. Mức giảm p50 Tin tổng hợp quan sát được khoảng **12,6%**; đây là hai lượt đo ở các thời điểm khác nhau, chưa phải A/B kiểm soát toàn bộ tải máy và mạng. Hiệu quả chắc chắn ở code là bớt một lượt mở/parse snapshot sản phẩm trên mỗi request của ba route.

**Vấn đề còn cần theo dõi:** lượt đo đầu có **1/20 lần gọi WordPress lấy 12 bài bị timeout 25 giây**, lượt chạy lại đạt 20/20. API vẫn có khoảng 65 truy vấn SQL; số lượng truy vấn không chứng minh truy vấn nào chậm. Hai phép thử cắt `_fields` hoặc `_embed` không đem lại cải thiện PHP/SQL đáng kể nên tui không đưa chúng vào production.

Với máy HDD, hướng tiếp theo là đo PHP-FPM worker queue, HDD iowait và thời gian SQL thực để xử lý các lượt chậm bất thường; không nên tắt Yoast/ACF hay thêm cache ghi đĩa mà thiếu bằng chứng. Đã lưu [checkpoint chi tiết](https://github.com/ngocnhanvo/psevn-actions/blob/main/docs/checkpoints/PSE_WP_SSR_LATENCY_2026-12-04.md).

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — hoàn tất
