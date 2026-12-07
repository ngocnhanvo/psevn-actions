# ChatGPT latest response — PSE

- Thời điểm: 2026-12-07, Asia/Ho_Chi_Minh
- Project: pse.vn
- Task: Thử tắt ACF + Yoast khỏi public WordPress Post list bootstrap
- PHP commit: e972e634b27d1dcdd4468dca622a927bc6c4c2ba
- Release run: 47743594211
- Baseline profile: 47743288777
- After profile: 47743811956
- Status: DONE

## Nguyên văn phản hồi cuối dự định gửi

Đã thử xong và tui **giữ luôn tối ưu này**: ACF + Yoast chỉ bị tắt ở anonymous `GET /wp-json/wp/v2/posts`; Post detail, Admin, authenticated request và write vẫn giữ đầy đủ.

| Đo 20 lượt | Trước | Sau | Giảm |
|---|---:|---:|---:|
| WP Posts p50 | 2,257s | **1,325s** | **41%** |
| WP PHP p50 | 881ms | **344ms** | **61%** |
| WP bootstrap p50 | 568ms | **221ms** | **61%** |
| Astro category SSR p50 | 2,578s | **1,816s** | **30%** |
| Astro SSR p95 | 3,681s | **2,563s** | **30%** |

HTML Astro category trước/sau đều **110.821 bytes**; trang `kien-thuc-nong-nghiep` vẫn render đủ **9 bài** và nội dung card/mô tả vẫn hiện. citeturn556836view0

PHP commit: `e972e634`  
Release: `47743594211` — PASS  
Benchmark sau: `47743811956` — PASS

Chế độ code: auto-build  
Cổng ghi source: bypass  
Trạng thái: DONE — hoàn tất
