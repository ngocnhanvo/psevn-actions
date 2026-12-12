# PSE — Xác minh lại chức năng quản lý LLM production (2026-12-13, Asia/Ho_Chi_Minh)

Project: pse.vn
Repo PHP: ngocnhanvo/psevn-php@master 0bcf0ee750eb4f95c9139d07ccccf8ee5b7cc074
Repo Astro: ngocnhanvo/psevn-astro@master 19aa16faa6cf766afc244389cbe51864fbe08b82
Repo Actions: ngocnhanvo/psevn-actions@main

## Phản hồi gửi người dùng

**Đã kiểm tra lại bằng GitHub repo và log chạy thật; chức năng quản lý LLM PSE đã hoàn thành và không cần sửa/deploy lại.**

| Kiểm chứng | Bằng chứng |
|---|---|
| PHP source master | 0bcf0ee — đúng SHA đã phát hành, chưa có commit mới |
| CI bảo mật và hồi quy | #49031069932 SUCCESS |
| FTPS production | #49031117013 SUCCESS; 7/7 file khớp hash sau triển khai |
| Chuyển cấu hình cũ | #49031474209 SUCCESS; 5 profile, 5 Tiếp nhận, 5 Phản hồi, encryption |
| Đọc lại Admin production | #49031599378 SUCCESS; HTTP 200, 2 lanes, active=true, profiles=5, không hiển thị API key |

Mã nguồn đã kiểm tra: `pse-ai-key-vault.php`, `pse-ai-llm-manager.php`, `LlmProviderConfig.php`; có kiểm tra quyền `manage_options`, nonce; Sodium vault ngoài public_html; cơ chế tắt cấu hình mới về wp-config.php.

Giao diện: https://admin.pse.vn/wp-admin/tools.php?page=pse-agent-llm

Không chạy lại CI/FTPS đã PASS và không phát sinh cuộc gọi thử tới nhà cung cấp AI. Hạn mức/quota của provider, cùng kiểm thử hội thoại RAG nhiều lượt trước đây, là vấn đề riêng; quản lý LLM không tự xử lý các vấn đề này.

Link bằng chứng:
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/49031069932
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/49031117013
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/49031474209
- https://github.com/ngocnhanvo/psevn-actions/actions/runs/49031599378

Chế độ code: auto-build
Cổng ghi source: bypass
Trạng thái: DONE — hoàn tất
