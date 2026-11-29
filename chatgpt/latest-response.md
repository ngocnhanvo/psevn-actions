# PSE — SSR optimization continuation

Time: 2026-11-29 15:00:01 Asia/Ho_Chi_Minh
Project: pse.vn
Repository: ngocnhanvo/psevn-actions
Branch: main
Astro production: bf914903dcccfe6f3dcd043d683a6b8ede554e27
PHP production: 51c8fbcc7794dae5ec551b06acefc83fcddcb437
State: PARTIAL for wider latency objective; releases and final QA verified.
Checkpoint: docs/checkpoints/PSE_SSR_OPTIMIZATION_2026-11-29.md

## Phản hồi dự định gửi

Đã triển khai production; **SSR danh mục giảm khoảng 30% TTFB p50**.

| SSR danh mục | Trước | Sau |
|---|---:|---:|
| p50 | 4,11 giây | **2,89 giây** |
| p95 | 8,91 giây | **7,55 giây** |

[Đợt đo cuối](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46239383594): **80/80 HTTP 200**, mỗi endpoint 20 mẫu từ GitHub runner. [QA desktop/mobile](https://github.com/ngocnhanvo/psevn-actions/actions/runs/46239735155): **10/10 PASS**, giữ đúng thứ tự bài, phân trang, SEO và 301/404.

Bootstrap PHP chỉ giảm nhẹ khoảng **51 ms**; OPcache đã bật. Tìm kiếm SSR p50 hiện **2,13 giây**, chưa chứng minh cải thiện thêm.

Mục tiêu API <500 ms và SSR p95 <1 giây vẫn chưa đạt. [Checkpoint](https://github.com/ngocnhanvo/psevn-actions/blob/main/docs/checkpoints/PSE_SSR_OPTIMIZATION_2026-11-29.md) đã ghi đầy đủ kết quả và bước đo tiếp.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: PARTIAL — chưa hoàn tất
