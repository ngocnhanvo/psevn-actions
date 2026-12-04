# PSE — kiểm tra tiếp SSR WordPress/PHP-FPM latency

Date: 2026-12-04 15:24 Asia/Ho_Chi_Minh
Project: pse.vn
Repository: ngocnhanvo/psevn-actions
Branch: main
PHP source master: e6eaf49e80e29d49df930d31924e2fcb04e68e31
Astro source master: 5c292b51de442f4538bb969db56da4a1ebe86d08
Checkpoint: docs/checkpoints/PSE_WP_SSR_LATENCY_2026-12-04.md
Production OPcache verification: https://github.com/ngocnhanvo/psevn-actions/actions/runs/47296769731

## Phản hồi gửi người dùng

## Kết quả kiểm tra tiếp — PSE.vn

Tui đã truy cập GitHub, đối chiếu source PHP/Astro \`master\` và đọc log đo production ngày 04/12/2026.

**Phát hiện quan trọng: vấn đề không nằm chủ yếu ở truy vấn danh mục, mà ở thời gian khởi tạo WordPress trước khi xử lý API.**

| Thành phần | Thời gian p50 sau tối ưu |
|---|---:|
| API danh mục | 2,38 giây |
| API SEO danh mục | 3,32 giây |
| Riêng bootstrap PHP của API SEO | 2,54 giây |
| Callback xử lý API SEO | 0,09 giây |
| Trang Astro SSR Tin tổng hợp | 4,85 giây |

Từ log chi tiết của API SEO, các giai đoạn đáng chú ý gồm:

- Trước điểm đặt profiler: khoảng 964 ms.
- Khởi tạo plugin: khoảng 431 ms.
- WordPress \`init\`: khoảng 720 ms.
- Khởi tạo REST API: khoảng 275 ms.

Các số này là trung vị của từng giai đoạn, không phải một phép đo duy nhất có thể cộng trực tiếp.

**Chưa thể kết luận Yoast là thủ phạm chính hoặc hosting yếu.** Đặc biệt, khoảng thời gian trước profiler còn bao gồm phần khởi tạo sớm và có thể chịu ảnh hưởng thời gian chờ PHP-FPM.

Tui cũng xác nhận Astro đang chạy song song ba yêu cầu cho chuyên mục \`tin-tong-hop\`. Vì vậy, việc một API được cải thiện không bảo đảm TTFB toàn trang giảm tương ứng.

### Đối chiếu thêm giữa code và hosting

Log cho thấy phần WordPress/PHP của API SEO chiếm khoảng **2,62 giây**, trong khi phần DNS, TCP và TLS chỉ chiếm một phần nhỏ hơn đáng kể. WordPress cũng phải nạp khoảng **1.555 file PHP** ở một mẫu đo API SEO.

Một phát hiện nữa: PHP đang chạy bằng \`fpm-fcgi\`, nhưng trạng thái OPcache trả về \`unavailable\`. Điều này **chưa chứng minh OPcache bị tắt**; cần xác minh cấu hình thực tế trên hosting.

So với hồ sơ ngày 29/11/2026, API SEO danh mục từng có TTFB p50 khoảng 2,05 giây, hiện là 3,32 giây. Sự thay đổi này cần được kiểm tra cùng tải server và các thay đổi PHP, không thể tự quy cho một plugin.

### Kết quả lượt đo bổ sung

Workflow [#47295537476](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47295537476) đã **PASS**, đủ 80/80 yêu cầu HTTP 200.

| Endpoint | TTFB p50 | TTFB p95 |
|---|---:|---:|
| WordPress — bài viết tối giản | 3,38 giây | 3,98 giây |
| WordPress — 12 bài viết đầy đủ | **3,99 giây** | **6,60 giây** |
| WordPress — SEO danh mục | 3,36 giây | 4,34 giây |
| Astro SSR — Tin tổng hợp | **5,51 giây** | **6,85 giây** |

Như vậy đã xác nhận thêm một nút thắt: **API lấy 12 bài viết đầy đủ hiện chậm hơn cả API SEO danh mục**.

Riêng API bài viết đầy đủ có thời gian PHP p50 khoảng 3,02 giây, gồm bootstrap khoảng 2,36 giây và callback khoảng 661 ms.

Các mẫu này chịu ảnh hưởng điều kiện tải thực tế, bao gồm một khoảng trùng với workflow đồng bộ Joomla, nên chưa thể dùng chúng để chứng minh hosting xuống cấp. Tuy nhiên, chúng củng cố kết luận rằng WordPress backend là nơi cần ưu tiên xử lý.

Tui kiểm tra thêm số truy vấn SQL trong cùng lượt đo:

| API bài viết | Số truy vấn | Dung lượng phản hồi |
|---|---:|---:|
| Tối giản | 11 | 2,4 KB |
| Đầy đủ, kèm ảnh đại diện | 65 | 100 KB |

Đây là bằng chứng cho thấy **API bài viết đầy đủ còn chi phí xử lý dữ liệu và truy vấn đáng kể**, ngoài thời gian bootstrap. Tuy nhiên, 65 truy vấn không đồng nghĩa với 65 truy vấn chậm; cần SQL timing thực tế mới xác định được truy vấn nào cần tối ưu.

### Phát hiện mới: PHP-FPM production không có Zend OPcache

Tui đã triển khai thêm chẩn đoán giới hạn trong header \`Server-Timing\`, rồi đo trực tiếp 20 lượt API SEO trên production.

Workflow [#47296769731](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47296769731) **PASS — 20/20 HTTP 200**. Cả 20 mẫu đều trả:

\`\`\`text
php_sapi = fpm-fcgi
php_opcache = unavailable
php_opcache_extension = absent
php_opcache_ini = unknown
\`\`\`

Đây là bằng chứng mạnh hơn phép đo trước: **extension Zend OPcache không được nạp trong PHP-FPM đang phục vụ WordPress**. Với mỗi lượt xử lý phải nạp khoảng 1.500 file PHP, việc thiếu OPcache rất có khả năng góp phần đáng kể vào thời gian khởi tạo.

Tuy nhiên, chưa thể khẳng định đây là nguyên nhân *duy nhất* khiến SSR chậm. API bài viết đầy đủ còn có 65 truy vấn SQL và thời gian xử lý callback đáng kể.

**Bước cần làm phía hosting:** bật/cài Zend OPcache cho đúng phiên bản PHP và đúng PHP-FPM pool của \`admin.pse.vn\`, sau đó xác minh \`opcache.enable=1\` và đo lại. Chỉ chỉnh \`wp-config.php\` hoặc mã WordPress không thể nạp một Zend extension đang vắng mặt khỏi PHP-FPM.

### Trạng thái triển khai và hướng xử lý

Tui đã commit hai thay đổi PHP:

- [Bổ sung chẩn đoán OPcache](https://github.com/ngocnhanvo/psevn-php/commit/a6204423f521956ecb5206d01bb889810e4d01f3)
- [Kiểm thử hồi quy](https://github.com/ngocnhanvo/psevn-php/commit/e6eaf49e80e29d49df930d31924e2fcb04e68e31)

Trong [workflow phát hành #47296533512](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47296533512), job PHP đã **PASS**: kiểm thử, upload một file, checksum và xác minh không build Astro. Nhưng **workflow tổng thể FAIL** do phép kiểm tra wp-admin bằng Playwright bị timeout 60 giây. Tui không tính lần phát hành này là QA toàn bộ PASS.

Tui chưa chỉnh cấu hình hosting vì không có quyền quản trị PHP-FPM. Không nên tiếp tục loại bỏ plugin Yoast/ACF để bù cho tình trạng thiếu OPcache trước khi xử lý cấu hình server.

Tui đã lưu bằng chứng và các bước nghiệm thu tiếp theo tại [checkpoint SSR ngày 04/12/2026](https://github.com/ngocnhanvo/psevn-actions/blob/main/docs/checkpoints/PSE_WP_SSR_LATENCY_2026-12-04.md).

**Kết luận hiện tại:** thiếu Zend OPcache trên PHP-FPM là vấn đề cấu hình server đã xác minh. Chưa thể công bố tối ưu TTFB thành công; cần hosting bật OPcache và kiểm thử lại, rồi mới xử lý SQL/hooks còn chậm.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: PARTIAL — chưa hoàn tất
