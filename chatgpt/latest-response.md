# PSE — Latest ChatGPT Response

- Verified at: 2026-12-24 19:00 Asia/Ho_Chi_Minh
- Project: pse.vn
- Repository: ngocnhanvo/psevn-actions @ main
- PHP source inspected: master b5a51e697a13660edf8f4644e4e39a7f61456c60
- Read-only diagnosis: https://github.com/ngocnhanvo/psevn-actions/actions/runs/51580476673
- No website source/CMS/deploy changes; field type support inference from source classification and screenshot, not a live authenticated reproduction.

Do **ESC Visual Builder chưa hỗ trợ Advanced Editor trong modal Thêm item mới** đó ông.

Mình đã dò source PHP của PSE: modal có cơ chế khóa những loại trường chưa hỗ trợ nhập liệu. Advanced Editor không được xử lý như trường văn bản thường nên ô bị xám, trong khi Năm, Ảnh và Alt vẫn sửa được.

Cần bổ sung trình soạn thảo rich text vào modal và lưu đúng HTML về ô tương ứng của ESC Table `pse_awards_vi`, chứ không chỉ bỏ thuộc tính khóa. Hiện chưa thay đổi dữ liệu hay code production.
