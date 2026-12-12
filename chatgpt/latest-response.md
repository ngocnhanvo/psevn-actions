# PSE Agent — loading ba chấm và mô tả công đoạn như ESC

- Ngày: 2026-12-13, Asia/Ho_Chi_Minh.
- Project: pse.vn.
- Repository source: ngocnhanvo/psevn-astro, branch master.
- Repository Actions: ngocnhanvo/psevn-actions, branch main.

## Phản hồi cuối cùng gửi người dùng

Tui đã cập nhật loading của Agent PSE theo mẫu ESC: ngay khi gửi câu hỏi sẽ hiện bong bóng trả lời với **ba chấm xanh nhảy lần lượt** và nhãn mô tả công đoạn. Nhãn cập nhật theo sự kiện SSE thực từ backend; token AI đầu tiên sẽ thay loading bằng bản nháp streaming. Khi provider reset, loading trở lại và xóa bản nháp cũ; khi hoàn tất hoặc lỗi, bong bóng tạm được gỡ. Có hỗ trợ giảm chuyển động và screen reader.

**Đã hoàn tất và xác minh:**
- PSE Astro mã UI được kiểm thử tại commit `62ce383e651c6cc0bb6b09d0ddb56a2a5f3e22f0`.
- Source CI [#49020511163](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49020511163) **PASS**, 6/6 suites, 34/34 bài test, 4 TypeScript parse checks và PHP source tests.
- WordPress Build Website → VPS: [#49020634883](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49020634883) **SUCCESS**, WordPress xác nhận tiếp nhận yêu cầu. Đây là build accepted, không tự coi như worker deploy attested.
- Độc lập Chrome QA trên production [#49020809208](https://github.com/ngocnhanvo/psevn-actions/actions/runs/49020809208) **PASS**: ba chấm nhảy, dòng công đoạn, animation chạy, loading biến mất khi có kết quả, phản hồi AI thực tế, SSE, lịch sử, mobile, scroll và copy. Một phần test dot dùng fixture SSE chỉ trong browser production, không ghi dữ liệu CMS.
- Đã cập nhật [Feature matrix](https://github.com/ngocnhanvo/psevn-astro/blob/master/docs/pse-agent-harness/FEATURE_MATRIX.md) đánh dấu PUB-019 CI_PASS + LIVE_PASS và [checkpoint](https://github.com/ngocnhanvo/psevn-astro/blob/master/docs/pse-agent-harness/checkpoints/CURRENT.md); document HEAD `54ebe13942c70743dda95382664c10ea273e98a1`.
- Không sửa ESC, không sửa PHP, không tạo pipeline deploy khác hay ghi WordPress nội dung.

**Chế độ code: auto-build**
**Cổng ghi source: bypass**
**Trạng thái: DONE — hoàn tất**
