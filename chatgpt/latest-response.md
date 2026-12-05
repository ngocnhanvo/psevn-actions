# ChatGPT latest response — PSE

- Thời điểm: 2026-12-05, Asia/Ho_Chi_Minh
- Project: pse.vn
- Task: Triển khai tối ưu tốc độ build theo đối chiếu Aqua Thanh Xuân
- Astro production SHA: ae9a3ab11ea69be044565e135a0d62370ddbd789
- PHP production SHA: 3a12206257f211ee9c361526782e19d460f35518
- Release controller SHA: 4199f8c0009641bbefc0305becedd87611d7f266
- Build Hub registry pin: 8edfb2901e1f784b5b047fb77ad9d8694e560f8c
- Status: DONE

## Nguyên văn phản hồi cuối dự định gửi

Đã triển khai xong lên production và nghiệm thu 3 lượt warm.

Hai tối ưu đã vào chính thức:
1. Product Categories tham gia compile-prefetch cùng các WordPress API khác.
2. Activation dùng signed prepared reuse: chuẩn bị trước ảnh/static tái sử dụng, swap image directory, giữ một private rollback backup và dọn backup cũ ngoài activation critical path.

Kết quả production:
- Product Categories: từ khoảng 0,329–0,381s xuống 0,009–0,010s.
- image_restore: từ 1,789s xuống 8–15ms.
- activation: từ 5,629s xuống 2,189–2,542s.
- Lượt warm #2 và #3 đều xác nhận cleanup rollback cũ removed=1.
- Lượt warm #3: Astro 16,405s; prepared reuse 3,190s; runtime env 1,093s; parallel pre-activation 3,401s; activation 2,542s; worker recorded 37,992s từ source preparation.
- Một lượt runtime-env tăng 6,997s nhưng lượt kế tiếp về 1,093s trên cùng code/path; đây là biến động FTPS/network. Không tắt HTTP deny/hash guard của .env để lấy tốc độ.
- Cả 3 lượt đều PSE_DIRECT_PRODUCTION_QA_PASS=PASS; /.env trả 404 và homepage trả 200.

Các revision:
- Astro: ae9a3ab
- PHP: 3a122062
- Actions/controller: 4199f8c
- Build Hub registry: 8edfb290
- Checkpoint hiệu năng: webnvnesc/vps-buildweb@7b1acc98

Bằng chứng chính:
- Source CI: psevn-actions run 47511585882 PASS.
- Scoped PHP release: 47511636560 PASS.
- Controller refresh: vps-buildweb 47511738391 PASS.
- Production triggers: 47511840334, 47512079813, 47512315404 PASS.
- Read-only observes: 47512003188, 47512201355, 47512435294 PASS.

Không áp dụng FTPS 4 chunks của Aqua vì PSE upload ZIP hiện chỉ khoảng 0,6–0,9s ở các lượt warm và phương án đó không có lợi cho PSE.

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — hoàn tất
