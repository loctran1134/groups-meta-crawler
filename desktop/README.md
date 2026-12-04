# Groups

Mở `release\Groups.exe`. Giữ `groups-worker.exe` cùng thư mục với app. Windows cần WebView2 Runtime.

1. Mở **Nguồn** để sửa link nhóm khi cần, mỗi dòng một nhóm.
2. Bấm **Quét 24h**. Dùng **Tất cả nhóm** để lọc theo nguồn, hoặc **Ctrl+K** để tìm trong bài và bình luận đã tải. Tìm kiếm hỗ trợ cả tiếng Việt có dấu và không dấu.
3. Bấm một thẻ để xem toàn văn, bình luận và phản hồi ở ngăn bên phải.
4. Chọn **Theo dõi đơn hàng** trong bài hoặc **Theo dõi** cạnh một bình luận. Các mục đã lưu nằm trong **Đơn hàng → Theo dõi**. **Xét duyệt** dành cho nháp liên quan đến đơn hàng khi tích hợp agent.

App hiển thị bài trong 24 giờ gần nhất theo GMT+7. PostgreSQL giữ bài, bình luận và trạng thái nguồn để mở lại sau khi đóng app. Mỗi lần quét đọc tối đa 20 trang bảng tin mỗi nhóm. App giữ bình luận đã lưu khi nguồn trả một phần dữ liệu và đánh dấu bình luận mới sau lần đầu ghi nhận bài. Các bài cũ đã theo dõi có thể mở lại từ **Đơn hàng → Theo dõi → Xem thảo luận**.

Mục **Phiên Facebook** nhận cookie phiên và giá trị `fb_dtsg` của chính tài khoản đang dùng. Các giá trị được truyền cho crawler cục bộ qua stdin và chỉ dùng trong bộ nhớ. Facebook quyết định nội dung mà phiên đó có thể đọc.

Khi cần phiên, mở nhóm trong Chrome đã đăng nhập. Trong DevTools, mở **Network**, tải lại trang rồi nhấp chuột phải vào một yêu cầu `graphql` đến `www.facebook.com`. Chọn **Copy → Copy as cURL (bash)** và dán trực tiếp vào **Cookie hoặc cURL** trong app. App chỉ đọc cookie và `fb_dtsg` từ nội dung dán. Bạn cũng có thể nhập riêng hai giá trị.

## Build

Từ thư mục dự án, cần Python 3.12, Rust MSVC và Visual Studio C++ Build Tools với Windows SDK.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install requests==2.34.2 pyinstaller==6.22.3 'psycopg[binary]==3.3.9' playwright==1.65.3
.\desktop\build.ps1
```

Để cấu hình PostgreSQL cục bộ, trỏ `setup-postgres.ps1 -PostgresBin` đến thư mục `bin` của PostgreSQL đã giải nén. App sẽ tự khởi động cụm cục bộ khi cần. Cụm mặc định nghe trên `127.0.0.1:55437` và dùng TOAST PGLZ. Để dùng PostgreSQL có sẵn, đặt biến môi trường `GROUPS_DATABASE_URL` trỏ đến một database mà tài khoản có quyền tạo schema `groups_app`.

## Phản hồi và tri thức

- Chọn **Viết bình luận** dưới bài hoặc **Trả lời** ở một bình luận. Lần đầu, bấm **Kết nối Facebook**, đăng nhập trong cửa sổ Chrome riêng rồi đóng cửa sổ đó. **Gửi** sử dụng giao diện Facebook trong hồ sơ Chrome riêng cho đúng bài hoặc bình luận. Nếu trang chưa xác nhận đã gửi, kiểm tra bài trên Facebook trước khi gửi lại. Bản nháp giữ trong phiên Groups đang mở.
- Trong **Tri thức**, thêm tệp UTF-8 dạng TXT, Markdown hoặc CSV và dùng **Thử truy hồi** để xem các đoạn được tìm thấy. PostgreSQL chia đoạn, khử trùng theo nội dung và tìm theo chỉ mục toàn văn. Khi tạo bản nháp, AI nhận tối đa bốn đoạn khớp cùng bài và bình luận đã chọn.
- Chạy [glidea/web2api](https://github.com/glidea/web2api) ở máy này. Trước khi mở Groups, đặt `WEB2API_KEY` thành khóa hiển thị trong Web2API. Các mặc định là `WEB2API_BASE_URL=http://127.0.0.1:3210/v1` và `WEB2API_MODEL=chatgpt/default`. Tùy chọn **AI soạn** dùng mô hình đã kết nối để tạo nháp có thể sửa.

Crawler gốc ở `engine/`, phiên bản `0dccf9f` của [facebook_post_comment_scraper](https://github.com/mohdtalal3/facebook_post_comment_scraper) (MIT).
