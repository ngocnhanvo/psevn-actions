# PSE.vn — xác minh nguyên nhân build WordPress 59 giây

Date: 2026-12-04 Asia/Ho_Chi_Minh
Project: pse.vn
Repository: ngocnhanvo/psevn-actions
Branch: main
Astro source master: c7e1d3d5410ebf213617a9b14e30e7d07c899fae
VPS diagnostic source: webnvnesc/vps-buildweb@cbecbe1160b123acafd43849d6679a5544b834f6
Status: SAVED — read-only timing analysis PASS

## Phản hồi gửi người dùng

Tui đã kiểm tra code WordPress và xác nhận **59 giây trên ảnh là thời gian thật của toàn bộ lượt build**, không phải lỗi hiển thị.

WordPress tính từ lúc nhận yêu cầu đến khi VPS gửi kết quả hoàn tất. Trong khi đó, con số **17 giây** tui báo trước chỉ là thời gian biên dịch Astro khi cache nóng.

Vì vậy, tối ưu Astro đã có tác dụng, nhưng toàn quy trình còn tốn thời gian ở các bước chuẩn bị source, kiểm tra, đóng gói, triển khai và nghiệm thu. Tui đang kiểm tra log đúng lượt build 18:49 để xác định bước nào chậm, thay vì lấy số liệu của lượt trước.

## Đã tìm thấy điểm chậm trong log production mới nhất

Ở lượt build gần nhất, **bước kích hoạt bản phát hành mất 10,68 giây**, trong khi lượt trước chỉ khoảng 5,56 giây.

| Công đoạn | Lượt trước | Lượt mới nhất |
|---|---:|---:|
| Preflight | 5,48 giây | 3,97 giây |
| Đóng gói | 2,57 giây | 2,42 giây |
| Upload song song | 1,01 giây | 3,43 giây |
| Kích hoạt bản phát hành | 5,56 giây | **10,68 giây** |

Riêng bên trong bước kích hoạt, thời gian khôi phục ảnh tăng từ **2,71 lên 4,72 giây**, còn giải nén ZIP tăng từ **0,95 lên 2,53 giây**.

Điều này cho thấy phần xử lý file trên hosting đích đang biến động đáng kể, dù cache biên dịch trên VPS vẫn HIT. Tuy nhiên, các số đo trên chưa giải thích hết 59 giây; cần tách tiếp thời gian chuẩn bị source và nghiệm thu cuối.

## Đã phân rã được đủ 59 giây

Tui bổ sung đo thời gian theo mốc thực tế trong nhật ký VPS, đối chiếu đúng bản production `c7e1d3d`.

| Công đoạn | Thời gian |
|---|---:|
| Tiếp nhận, xếp hàng và chuẩn bị source | ~7,9 giây |
| Preflight và chuẩn bị chạy Astro | 5,9 giây |
| **Biên dịch Astro** | **19,8 giây** |
| Kiểm tra bản biên dịch | 0,3 giây |
| Đóng gói | 2,5 giây |
| Kiểm tra vận chuyển và upload | 3,9 giây |
| **Kích hoạt trên hosting** | **10,8 giây** |
| Xác minh production và QA | 4,5 giây |
| Gửi kết quả về WordPress | 3,4 giây |
| **Tổng cộng** | **~59 giây** |

Vậy **cache ESC đã hoạt động đúng**: lượt build thật chỉ mất khoảng 20 giây để biên dịch. Phần còn lại khoảng 39 giây nằm ở điều phối và phát hành, nổi bật nhất là kích hoạt file trên hosting HDD.

**Kết luận:** Tối ưu từ ESC đã được bật trên PSE. Phép đo 17 giây trước đó là benchmark biên dịch, không phải thời gian bấm nút WordPress; ước tính 35–45 giây trước của tui đã thiếu một số bước thực tế.

Tui đã thêm công cụ chẩn đoán **chỉ đọc** để tách thời gian theo từng mốc trong nhật ký VPS. [Lượt đo và kiểm thử PASS](https://github.com/webnvnesc/vps-buildweb/actions/runs/47329144316). Báo cáo build xác nhận `build_seconds=19`, cả deploy và production QA đều PASS. Không có thay đổi mới đối với pipeline production trong lượt chẩn đoán này.

Để giảm tổng thời gian xuống dưới 45 giây, cần tối ưu riêng phần khôi phục ảnh/giải nén trên hosting và phần điều phối, nhưng phải giữ kiểm tra nguồn, chữ ký, rollback và QA. Hiện chưa có phép đo I/O wait của HDD nên chưa thể kết luận ổ cứng quá tải hay quy trách nhiệm hoàn toàn cho hosting.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — hoàn tất
