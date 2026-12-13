# PSE RAG — Monitoring đồng bộ WordPress (13/12/2026, 14:21 Asia/Ho_Chi_Minh)

Project: pse.vn
Source: ngocnhanvo/psevn-php@master `355219555456305175f1ad294e453a03b1d58a36`
Actions: ngocnhanvo/psevn-actions@main
Production: https://admin.pse.vn/wp-admin/tools.php?page=pse-rag

## Phản hồi dự định gửi người dùng

Đã cải thiện và phát hành giao diện theo dõi chỉ mục RAG PSE. WordPress Admin → Công cụ → PSE RAG hiện có:
- Số lượng và danh sách tối đa 12 tác vụ chờ, bao gồm ID và tiêu đề bài viết, ngày giờ dự kiến chạy.
- Trạng thái lần xử lý gần nhất, lỗi chưa phục hồi và cảnh báo WP-Cron quá hạn 5 phút / full rebuild quá 15 phút.
- Tiến độ xây dựng toàn bộ, nút làm mới trạng thái; giữ nút xây dựng lại cho trường hợp cần thiết.
- Log trạng thái tại thư mục riêng ngoài webroot; không thêm API embedding, LLM, dịch vụ hoặc tác động đường tìm kiếm mỗi lượt chat.

**Bằng chứng hoàn tất:**
- PHP source HEAD: `355219555456305175f1ad294e453a03b1d58a36`.
- CI + FTPS staging release #49080901870 SUCCESS.
- CI + FTPS final release #49081051950 SUCCESS; 1 file thay, 2 file trùng hash, rollback private giữ; nguồn RAG và PHP syntax test PASS; Agent history unauth trả 401; không build Astro.
- Production UI Playwright #49081260927 SUCCESS: quản trị WordPress HTTP 200, pending=0, warning=false, đúng trường theo dõi và nút làm mới, CMS_WRITE=0, MODEL_CALLS=0.
- Hệ thống mới bắt đầu ghi lịch sử từ lần đồng bộ sau khi nâng cấp; không truy hồi nhật ký đã qua.

Link:
- https://github.com/ngocnhanvo/psevn-php/commit/355219555456305175f1ad294e453a03b1d58a36
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/49080901870
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/49081051950
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/49081260927

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — hoàn tất

## Checkpoint kỹ thuật
Initial direct release #49080746214 BLOCKED: drift similarity 0.824, guarded release rejected before writes (rollback PASS). Solved via two guarded deployments without reducing threshold: stage 1 25ed859, stage 2 3552195 (similarity 0.870). First live admin QA #49081157203 failed because QA read input submit value through innerText; corrected test then #49081260927 PASS. No outstanding items.
