# PSE RAG — nâng cấp nhẹ theo ESC, nghiệm thu 13/12/2026

Project: pse.vn. Backend: ngocnhanvo/psevn-php@master bb23347a226625fad3de12c585671d05eec8d785. Actions: ngocnhanvo/psevn-actions@main.

## Nội dung phản hồi cuối cùng gửi người dùng

**Kết quả bổ sung sau phát hành:** bản nâng cấp RAG đã lên production và khớp **3/3 file PHP**, bảo vệ lịch sử chat HTTP **401**. CI đã PASS. Kiểm thử thật cũng xác nhận danh sách sáu tài liệu cổ đông đúng thứ tự, và một lượt tin mới nhất đúng ngày/link, không lẫn giá sản phẩm.

Tuy nhiên, kiểm thử hồi quy chatbox toàn diện **chưa PASS**: một lượt bị timeout ở câu hỏi giới thiệu công ty, lượt tiếp theo bị timeout ở câu hỏi tin mới nhất.

Tui đã kiểm tra log Agent production bằng quy trình **chỉ đọc, không gửi thêm yêu cầu AI**. Trong khoảng 3 giờ, có **8 lỗi hết quota, 7 lỗi rate limit, 36 sự kiện chuyển provider và 20 retry**. Điều này cho thấy giới hạn provider hiện có đang gây áp lực lên thời gian phản hồi, nhưng chưa đủ để khẳng định đó là nguyên nhân trực tiếp của từng timeout.

**Không cài dịch vụ mới, không tăng phí hạ tầng, không thêm Semantic Search/Reranker.** Đã lưu checkpoint chi tiết ở `docs/checkpoints/PSE_RAG_ESC_LIGHTWEIGHT_2026-12-13.md`; không cần deploy lại PHP. Bước còn thiếu là nghiệm thu hồi quy chatbox trọn vẹn khi provider ổn định, hoặc truy vết lỗi SSE theo request nếu tiếp tục timeout. Tui không tự đổi nhà cung cấp hay gói AI trả phí.

Bằng chứng:
- [CI PASS #49027438125](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49027438125)
- [FTPS bảo mật PASS #49027824567](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49027824567)
- [Browser QA PARTIAL #49027860760](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49027860760)
- [Provider telemetry PASS #49028485382](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49028485382)

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: PARTIAL — chưa hoàn tất
