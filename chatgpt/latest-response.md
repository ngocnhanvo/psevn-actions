# PSE — xác minh hosting đã bật OPcache

Date: 2026-12-04 15:35 Asia/Ho_Chi_Minh
Project: pse.vn
Repository: ngocnhanvo/psevn-actions
Branch: main
Checkpoint: docs/checkpoints/PSE_WP_SSR_LATENCY_2026-12-04.md
Production OPcache QA: https://github.com/ngocnhanvo/psevn-actions/actions/runs/47296769731/attempts/2
Production SSR follow-up QA: https://github.com/ngocnhanvo/psevn-actions/actions/runs/47295537476/attempts/2

## Phản hồi gửi người dùng

## Đã xác nhận hosting cài OPcache thành công!

Tui vừa chạy lại kiểm thử trực tiếp trên production `admin.pse.vn` ngày 04/12/2026.

**PASS — 20/20 yêu cầu HTTP 200**

Kết quả từ PHP-FPM:

```text
php_sapi              = fpm-fcgi
php_opcache           = enabled
php_opcache_extension = present
php_opcache_ini       = on
```

Như vậy, **Zend OPcache đã thực sự hoạt động trong PHP-FPM phục vụ WordPress**, không chỉ được cài đặt trên hosting.

### Hiệu năng đã cải thiện rõ rệt

| Chỉ số | Trước | Sau | Cải thiện |
|---|---:|---:|---:|
| API SEO — TTFB p50 | 4,05 giây | 2,21 giây | 45,5% |
| WordPress bootstrap p50 | 2,68 giây | 0,88 giây | 67,1% |
| API SEO — TTFB p95 | 5,78 giây | 3,19 giây | 44,8% |

Đây là hai lượt đo thực tế, chưa phải phép thử A/B có kiểm soát hoàn toàn. Tuy nhiên, kết quả đủ mạnh để xác nhận việc bật OPcache đã khắc phục một phần đáng kể nút thắt khởi tạo WordPress.

**Bằng chứng:** [GitHub Actions #47296769731 — attempt 2](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47296769731/attempts/2).

### Đo lại toàn bộ trang SSR — kết quả cũng tốt hơn

Bộ kiểm thử mở rộng đã **PASS 80/80 yêu cầu**.

| Endpoint | TTFB p50 trước | Sau OPcache | Giảm |
|---|---:|---:|---:|
| WordPress — bài viết tối giản | 3,38s | 2,05s | 39,3% |
| WordPress — 12 bài viết đầy đủ | 3,99s | 2,39s | 40,2% |
| WordPress — SEO danh mục | 3,36s | 1,63s | 51,5% |
| **Astro SSR — Tin tổng hợp** | **5,51s** | **3,42s** | **38,0%** |

TTFB p50 trang SSR Tin tổng hợp: trước 5,511 giây, sau 3,419 giây. Đo từ GitHub-hosted runner.

Bằng chứng: [Workflow #47295537476 — attempt 2](https://github.com/ngocnhanvo/psevn-actions/actions/runs/47295537476/attempts/2).

**Kết luận:** Hosting đã xử lý đúng vấn đề OPcache, và tốc độ SSR thực tế cũng cải thiện đáng kể. Tuy nhiên, mức 3,42 giây vẫn còn tương đối chậm; nếu tiếp tục tối ưu, nên tập trung vào WordPress hooks, API bài viết đầy đủ và phần thời gian ngoài PHP thay vì thay đổi kiến trúc SSR.

Đã cập nhật checkpoint [PSE_WP_SSR_LATENCY_2026-12-04.md](https://github.com/ngocnhanvo/psevn-actions/blob/main/docs/checkpoints/PSE_WP_SSR_LATENCY_2026-12-04.md).

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — hoàn tất
