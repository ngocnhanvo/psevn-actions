# PSE.vn — HDD và công đoạn giải nén production

Date: 2026-12-04 Asia/Ho_Chi_Minh
Project: pse.vn
Repository: ngocnhanvo/psevn-actions
Branch: main
Status: SAVED — đối chiếu vị trí giải nén từ workflow production, không thay đổi source/deploy

## Phản hồi gửi người dùng

Đúng là **HDD có thể làm chậm việc giải nén và xử lý hàng trăm file nhỏ**, nhưng có một điểm cần phân biệt ở PSE.

Quy trình hiện tại là:

VPS Build Hub — build Astro, tạo ZIP
→ FTPS — chuyển ZIP đến hosting PSE
→ Hosting PSE.vn — PHP giải nén, khôi phục ảnh và kích hoạt

Vì vậy, ổ HDD chứa source trên VPS Build Hub **không nhất thiết là ổ đĩa thực hiện giải nén**. Nếu hai môi trường dùng chung máy hoặc chung ổ đĩa thì HDD mới tác động trực tiếp đến cả hai.

### Log thực tế của PSE

| Thao tác khi kích hoạt | Thời gian |
|---|---:|
| Giải nén ZIP | 2,53 giây |
| Khôi phục ảnh | **4,72 giây** |
| Khôi phục static files | 0,62 giây |
| Dọn dẹp | 1,35 giây |
| **Tổng kích hoạt, gồm các bước khác** | **10,68 giây** |

Như vậy, **khôi phục ảnh đang tốn thời gian hơn giải nén ZIP**. Đây là nơi đáng kiểm tra đầu tiên, đặc biệt khi hosting dùng HDD.

Tui chưa có số liệu `iowait` hoặc thông tin ổ đĩa thực tế của hosting đích, nên chưa thể kết luận HDD là nguyên nhân chính. Muốn giảm thời gian mà không ảnh hưởng an toàn deploy, cần xác minh hai môi trường có dùng chung ổ đĩa không và đo I/O trong lúc kích hoạt.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — hoàn tất
