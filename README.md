# Groups

Ứng dụng Tauri cho Windows để theo dõi bài viết và bình luận trong nhóm Facebook.

- **Bảng tin** hiển thị bài trong 24 giờ, xem trước bình luận, lọc nhóm và lọc bài chưa xem.
- **Phản hồi** hỗ trợ soạn thủ công hoặc nhờ Web2API soạn nháp. Nút **Gửi** thử gửi từng phản hồi qua giao diện Facebook trong hồ sơ Chrome riêng. Luồng gửi đã được kiểm thử với trang giả lập.
- **Tri thức** chia tệp TXT, Markdown và CSV thành đoạn, lập chỉ mục toàn văn trong PostgreSQL và truy hồi tối đa bốn đoạn liên quan cho mỗi bản nháp.
- **Đơn hàng** lưu các bài và bình luận đã đánh dấu để theo dõi.

## Build trên Windows

Cần Python 3.12, Rust với toolchain MSVC, Visual Studio C++ Build Tools cùng Windows SDK, và WebView2 Runtime.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install requests==2.34.2 pyinstaller==6.22.3 'psycopg[binary]==3.3.9' playwright==1.65.3
.\desktop\build.ps1
```

Mở `release\Groups.exe` và giữ `groups-worker.exe` cùng thư mục. Xem [hướng dẫn cấu hình PostgreSQL và Web2API](desktop/README.md). Nhập các link nhóm trong **Nguồn**.

## Thành phần bên thứ ba

- Crawler được lấy từ [facebook_post_comment_scraper](https://github.com/mohdtalal3/facebook_post_comment_scraper/tree/0dccf9f378622930994ed9e7e7989f70fb9367a8) và điều chỉnh cho Groups. [Giấy phép MIT](engine/LICENSE)
- [Giấy phép font Geist](desktop/ui/fonts/OFL-Geist.txt)
