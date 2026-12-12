# Kiểm tra khả năng hosting PSE chạy Hybrid RAG — 13/12/2026 (Asia/Ho_Chi_Minh)

Dự án pse.vn. Nguồn: ngocnhanvo/psevn-actions@main, WordPress Site Health authenticated và FTPS chỉ đọc.
QA: https://github.com/ngocnhanvo/psevn-actions/actions/runs/49026669182 SUCCESS.
Checkpoint: https://github.com/ngocnhanvo/psevn-actions/blob/main/docs/checkpoints/PSE_RAG_HOSTING_CAPACITY_2026-12-13.md

## Kết quả gửi người dùng

**Đã kiểm tra thực tế hosting PSE.** Hosting WordPress/Astro và VPS Build là hai vai trò khác nhau; tồn tại VPS build không chứng minh có tài nguyên dư cho dịch vụ AI.

| Mục | Thực đo |
|---|---|
| PHP | 8.3.37, Linux x86-64, PHP-FPM |
| PHP memory_limit | 256 MB trên tiến trình |
| PHP time_limit | 30 giây |
| BM25 được lưu ở thư mục riêng ngoài webroot | 124 tài liệu, 267 chunks tiếng Việt, file nén 104.298 bytes (~102 KiB) |
| WordPress/frontend FTPS roots | Cả hai đọc được |
| Tổng RAM/vCPU/disk dư và SSH/Docker | Chưa xác định bằng FTPS và Site Health |

**Đánh giá:** Dữ liệu vector hiện nhỏ. 267 × 384 chiều float32 tương đương khoảng 0,39 MiB vector thô, không cần dựng Qdrant riêng để lưu/truy vấn với quy mô hiện tại. WordPress PHP đủ phù hợp BM25/hybrid fusion và chấm điểm vector đã tính sẵn. **Không nên chạy model embedding và reranker neural trực tiếp bên trong PHP request 256M/30s**. Chưa được kết luận hosting có đủ CPU/RAM vật lý để vận hành một inference daemon Python dài hạn.

**Cần cài gì:** Nếu làm semantic vector thật và reranker local, ưu tiên trên Linux VPS được xác nhận đủ tài nguyên: Python 3.10+, venv, ONNX Runtime hoặc FastEmbed, mô hình embedding đa ngôn ngữ, reranker ONNX tùy benchmark, dịch vụ API nội bộ có xác thực và process manager. Đồng bộ embeddings/chunks về WordPress và giữ BM25, locale, taxonomy, ngày công bố, citations/fallback. Vector index nhỏ có thể lưu file/SQLite, Qdrant chưa bắt buộc.

Nếu muốn **không cài runtime hay dịch vụ mới**, có thể dùng BM25 + LLM query rewrite/LLM rerank qua API hiện tại, nhưng đây **không phải semantic vector search** và có thể tăng token AI.

**Chưa kiểm chứng:** Tổng RAM trống/CPU quota/ổ trống, khả năng SSH/Docker và chạy long-lived process của shared hosting/VPS Build. Cần read-only SSH hoặc trang quản trị hosting xác thực để đo, sau đó benchmark p95 độ trễ; không tự hứa phí hạ tầng bằng 0 nếu phải nâng cấp. Trước khi embed, kiểm tra lại tính đầy đủ của 124 records so với bài đã publish.

Không cài đặt package hay sửa hosting/WordPress, không FTP write và không build Astro.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: PARTIAL — chưa hoàn tất
