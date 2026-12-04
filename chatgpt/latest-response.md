# PSE.vn — so sánh thời gian các bước PSE với ESC.vn

Date: 2026-12-04 Asia/Ho_Chi_Minh
Project: pse.vn
Repository: ngocnhanvo/psevn-actions
Branch: main
Status: SAVED — verified historical ESC direct production diagnostics and current ESC WordPress latency

## Phản hồi gửi người dùng

Tui đã tìm được số đo production thực tế của **ESC.vn** trong log VPS ngày 02/12/2026, đồng thời đối chiếu với báo cáo WordPress ngày 04/12/2026.

## So sánh ESC.vn và PSE.vn

| Công đoạn | ESC.vn | PSE.vn |
|---|---:|---:|
| Tiếp nhận, xếp hàng và chuẩn bị source | Git/cache **2,6–3,2 giây**; chưa tách riêng thời gian chờ hàng đợi | ~7,9 giây, gồm cả hàng đợi |
| Preflight và chuẩn bị chạy Astro | **4–5 giây** trước khi gọi Astro CLI | 5,9 giây |
| Kích hoạt trên hosting | **3–4 giây** | **10,8 giây** |
| Xác minh production và QA | **~1 giây** cho live smoke | 4,5 giây, gồm cả bước xác minh phát hành |

Các bước không hoàn toàn đồng nhất: ESC dùng pipeline phát hành riêng, còn PSE có thêm các bước xác minh. Bảng này cho biết thời gian quan sát được, không coi mọi chênh lệch là phần có thể loại bỏ.

Nguồn: [ESC — nhật ký production 35 giây](https://github.com/webnvnesc/vps-buildweb/actions/runs/46830894820) và [ESC — nhật ký production 40 giây](https://github.com/webnvnesc/vps-buildweb/actions/runs/46839917638).

**Điểm chênh lệch lớn nhất có số liệu trực tiếp là kích hoạt trên hosting:** PSE mất 10,8 giây, ESC chỉ 3–4 giây, tức PSE chậm hơn khoảng 7 giây ở riêng bước này.

**Theo số liệu WordPress ESC ngày 04/12**, 17 lượt build thường hợp lệ có trung vị **41,99 giây** và lượt thường mới nhất **44,64 giây**. PSE ở ảnh là **59 giây**, chậm hơn lượt ESC này **14,36 giây**. [ESC WordPress build timing audit](https://github.com/ngocnhanvo/escvn-actions/actions/runs/47257209428).

Như vậy ưu tiên tiếp theo ở PSE nên là **khâu kích hoạt trên hosting** (khôi phục ảnh, giải nén ZIP) và đo chính xác độ trễ queue/QA. Tui chưa thay đổi code hoặc chạy build mới để lấy số liệu này; đây là đối chiếu log đã có.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — hoàn tất
