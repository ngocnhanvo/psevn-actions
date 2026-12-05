Đã dò xong toàn bộ dữ liệu WordPress live trong đúng 3 nhóm ông hỏi. Kết quả là **Product và TablePress đã sạch**, còn **Page vẫn còn 10 record chứa `pse.webnvn.com`**.

| Nhóm | Đã quét | Còn `pse.webnvn.com` |
|---|---:|---:|
| Page | 31 | **10** |
| Product | 57 | **0** |
| TablePress | 13 | **0** |

Trong 10 Page còn sót có **9 Page đang publish** và **1 Page trong Trash**:

| ID | Page | Số lần trong nội dung gốc |
|---:|---|---:|
| 83674 | `kali-phu-my-bot-mop-mo-ta-va-hdsd` | 6 |
| 83572 | `kali-phu-my-mo-ta-cac-bien-the` | 8 |
| 83528 | `kali-phu-my-bot-canada-mo-ta-va-hdsd` | 6 |
| 81050 | `thong-tin-tai-chinh` | 3 |
| 81045 | `kenh-phan-phoi` | 3 |
| 81043 | `he-thong-phan-phoi-san-pham-tai-cac-tinh-mien-dong-nam-bo` | 1 |
| 81039 | `quy-che-nha-phan-phoi` | 2 |
| 81029 | `tai-lieu-huong-dan-su-dung-phan-bon` | 7 |
| 83593 | `npk-phu-my` | **22** |
| 83524 | `kali-phu-my-mo-ta-va-hdsd__trashed` — Trash | 6 |

Riêng **9 Page đang publish có tổng 58 lần** xuất hiện hostname cũ. Tất cả đều nằm trực tiếp trong **`content.raw` / `content.rendered` của Page**. Audit editor cho kết quả `editor_only_matches=0`, nên **không có trường hợp nào chỉ ẩn trong ACF/meta/editor** mà REST không thấy.

Audit chạy READ ONLY và thành công ở Actions run **#2 / ID 47498044083**; không sửa dữ liệu WordPress và không cần kích Astro build. Tui cũng đã để lại audit workflow để sau này có thể rà lại toàn bộ 3 nhóm bằng một lượt.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — hoàn tất