# PSE — WordPress REST & Astro SSR performance, 2026-11-29 (Asia/Ho_Chi_Minh)

Project: pse.vn
Knowledge: ngocnhanvo/knowledge@main
Astro: ngocnhanvo/psevn-astro@master, production SHA c491e5ba96c3dc33963637ac0854049dc63f3fb3
WordPress PHP: ngocnhanvo/psevn-php@master, source SHA 755d6070a5482228f827414b3226a3acffa495a7
Actions: ngocnhanvo/psevn-actions@main
Checkpoint: https://github.com/ngocnhanvo/psevn-actions/blob/main/docs/checkpoints/PSE_SSR_OPTIMIZATION_2026-11-29.md

## Toàn bộ nội dung phản hồi dự định gửi (gộp các phần đã phát)

### Đã triển khai
1. Astro `src/pages/ssr/posts/[slug]/[page].astro`: bắt đầu lấy Posts ngay sau khi xác định category ID, đồng thời đợi category registry. Giữ nguyên SSR, cache, 404, chuyển hướng `?cat=`, phân trang và ngoại lệ loại danh mục con của `tin-cong-ty`.
   - Commit: https://github.com/ngocnhanvo/psevn-astro/commit/c491e5ba96c3dc33963637ac0854049dc63f3fb3
   - Full Astro source Vitest: https://github.com/ngocnhanvo/psevn-actions/actions/runs/46234110884 PASS.
2. WordPress MU `pse-published-post-search.php`: thêm `pse_perf=1` opt-in GET-only Server-Timing đo thời gian PHP boot, callback, pre-serve và đếm SQL; không thay JSON hay bật SAVEQUERIES.
   - PHP test + FTPS một file checksum PASS: https://github.com/ngocnhanvo/psevn-actions/actions/runs/46233932638
3. Theo kết quả đo, tối ưu `wp-content/mu-plugins/disable-plugins-for-api.php` bằng cách thêm `/wp-json/pse/v1/post-search` vào nhóm REST đọc nhẹ. Loại plugin WooCommerce, TablePress, tiện ích admin và trigger không liên quan; không bỏ hook build của việc sửa Post.
   - PHP source SHA 755d6070a5482228f827414b3226a3acffa495a7, offline regression PASS.
   - Exact one-file checksum + rollback guarded FTPS PASS: https://github.com/ngocnhanvo/psevn-actions/actions/runs/46235039344
4. WordPress Build Website chính thức https://github.com/ngocnhanvo/psevn-actions/actions/runs/46234054552 PASS đã gọi pipeline production duy nhất https://github.com/ngocnhanvo/psevn-actions/actions/runs/46234102386 PASS. Deploy SHA đúng c491e5ba, signed PHP activation/FTP PASS.
   - SSR production QA https://github.com/ngocnhanvo/psevn-actions/actions/runs/46234264539 PASS
   - Trang chủ/tìm kiếm live QA https://github.com/ngocnhanvo/psevn-actions/actions/runs/46234264540 PASS.
   - PHP-only plugin optimization KHÔNG build Astro lại.

### Kết quả thực tế, 20 mẫu mỗi endpoint, từ GitHub Actions

Baseline (https://github.com/ngocnhanvo/psevn-actions/actions/runs/46234294114), 140/140 HTTP 200:
| Endpoint | TTFB p50 ms | p95 ms | PHP p50 ms |
|---|---:|---:|---:|
| WP minimal Posts | 2003 | 2977 | 1279 |
| WP category registry | 2077 | 5827 | 1278 |
| WP selected category | 2054 | 3591 | 1290 |
| WP public Post Search | 4065 | 5362 | 3202 |
| WP related article | 2412 | 2891 | 1467 |
| Astro category SSR | 4511 | 8257 | n/a |
| Astro search SSR | 4244 | 9227 | n/a |

Post Search REST sau PHP fix (https://github.com/ngocnhanvo/psevn-actions/actions/runs/46235119876), 20/20 HTTP 200:
- TTFB p50 **4065 -> 1894 ms** (~53% giảm), p95 **5362 -> 2973 ms** (~45% giảm).
- PHP p50 **3202 -> 1242 ms** (~61% giảm).
- PHP trước callback (wp_boot) p50 **3155 -> 1206 ms**; callback p50 **42 -> 37 ms**. Do đó tăng tốc đến từ bootstrap/plugin, không phải độ lớn JSON.
- Astro SSR tìm kiếm sau PHP fix (https://github.com/ngocnhanvo/psevn-actions/actions/runs/46235253932), 20/20 HTTP 200: TTFB p50 **4244 -> 1658 ms** (~61% giảm), p95 **9227 -> 3134 ms** (~66% giảm).

### Đánh giá
- WordPress bootstrap vẫn khoảng 1.2 giây cho các REST nội dung cơ bản, còn ngoài PHP vẫn có trễ DNS, TCP/TLS và webserver/queue. Không thể khẳng định hosting yếu, cũng không thể khẳng định SQL chậm chỉ từ số truy vấn.
- SSR danh mục p50 4.51 giây/p95 8.26 giây. Thay đổi Astro đã PASS test/deploy, nhưng chưa chứng minh giảm đáng kể tốc độ danh mục so với baseline cũ chỉ vài mẫu. Muốn giảm thêm cần khảo sát lấy Posts theo slug đồng thời với metadata/category registry, với hợp đồng kiểm thử ID, tổng số, phân trang, descendants, điều hướng và SEO trước khi sửa.
- Các mục tiêu dài hạn API <500ms, SSR p95 <1s chưa đạt. Ưu tiên profile sâu WordPress/PHP-FPM/SQL và danh mục trước khi quyết định nâng hosting.
- Chênh lệch before/after từ hai đợt đo khác thời điểm không phải A/B đồng nhất cache/tải/địa lý, tuy nhiên cải thiện ở cả PHP boot, WP REST và Astro SSR tìm kiếm là bằng chứng nhất quán.
- Không thay kiến trúc cache, không thay SSR, không build pipeline thứ hai, không sửa dữ liệu bài viết.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: PARTIAL — chưa hoàn tất
