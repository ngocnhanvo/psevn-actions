# PSE RAG vs ESC RAG — kiểm tra source (13/12/2026)

Dự án: pse.vn. So sánh read-only PSE PHP master với ESC PHP master (tham chiếu). Không sửa code hay triển khai.

## Phản hồi cuối cùng gửi người dùng

**PSE đã có nền tảng RAG khá đầy đủ, nhưng chưa tương đương hoàn toàn với ESC. Và điều quan trọng là: cả PSE lẫn ESC hiện chưa có bộ tìm kiếm semantic bằng embedding kết hợp reranker chuyên dụng trong hệ thống RAG local đã kiểm tra được.**

- **PSE:** có BM25, tìm kiếm từ khóa trên dữ liệu WordPress, bộ xếp hạng theo độ liên quan, lọc nguồn, và LLM Planner.
- **ESC:** cũng dùng BM25, nhưng đã cải tiến thêm truy vấn theo ngữ cảnh hội thoại, mở rộng nội dung liên quan và một số cơ chế bổ sung bằng chứng khi Skill không đủ dữ liệu.
- **Semantic vector search:** chưa thấy triển khai embedding và tìm kiếm theo độ tương đồng vector ở cả hai.
- **Reranker:** có thuật toán tính lại điểm liên quan theo quy tắc, nhưng chưa có neural reranker/cross-encoder chuyên dụng.
- **LLM hiểu ý định** không đồng nghĩa với semantic vector search.

| Khả năng | PSE | ESC |
| --- | --- | --- |
| BM25 local, chỉ mục từng ngôn ngữ | Có | Có |
| Embeddings / vector search | Chưa có | Chưa có |
| Neural reranker chuyên dụng | Chưa có | Chưa có |
| Heuristic ranking | KnowledgeIndex, ưu tiên heading/source/evidence | BM25 score, boost ưu tiên intent/domain |
| Contextual fallback | Chủ yếu Planner, resolver và fallback scoped | searchWithContext, query hints từ Planner và mốc thời gian |
| Dữ liệu TablePress | Structured chunks, provenance, citations | Bổ sung bảng vào trang đã xuất bản |

**Nguồn đối chiếu:** `psevn-php/wp-content/mu-plugins/esc-agent/src/Core/RagIndex.php`, `psevn-php/.../Knowledge/KnowledgeIndex.php`, `escvn-php/wp-content/mu-plugins/esc-agent/src/Core/RagIndex.php`, `escvn-php/wp-content/mu-plugins/esc-zz-agent-rag.php` (nhánh master).

**Đề xuất:** không nên sao chép nguyên ESC. Giữ RAG WordPress/locale/citations của PSE, bổ sung hybrid retrieval (BM25 + multilingual embeddings), hợp nhất kết quả, rồi rerank top 10–20 bằng cross-encoder nếu kiểm thử chứng minh lợi ích. Riêng truy vấn “tài liệu cổ đông mới nhất” phải tiếp tục lấy theo taxonomy và ngày đăng WordPress, không để semantic ranking thay thứ tự công bố.

**Phạm vi kiểm tra:** source hiện hành, chưa đo benchmark hiệu năng/độ chính xác RAG end-to-end trên production.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — hoàn tất
