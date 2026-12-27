# Avalon Vote

Web tĩnh (HTML / CSS / JS thuần) hỗ trợ bỏ phiếu realtime cho board game **Avalon**, thay thế token lập đội và thẻ nhiệm vụ để khỏi phải xào bài.

- **Link chơi:** https://khanhduyyy.github.io/avalon-vote/

## Cách chơi
1. **Tạo phòng mới** để làm **Host** (hoặc bấm vào phòng đang mở trong **Danh sách phòng** để tham gia).
2. Khi vào phòng, nhập tên hiển thị — **mỗi tab là 1 người chơi riêng** (thoát ra chỉ cần mở lại web vào phòng đặt tên lại).
3. Trong phòng có 2 nút **chỉ Host bấm được**:
   - **Bỏ phiếu lập đội:** Mọi người chọn **Chấp thuận / Từ chối**. Đủ phiếu sẽ hiện popup **Lập đội thành công** (`Chấp thuận > Từ chối`) hoặc **Lập đội thất bại** (ẩn số phiếu và người chọn).
   - **Làm nhiệm vụ:** Host tick checklist những người tham gia rồi bấm **OK**. Chỉ những người được chọn mới thấy 2 nút **Thành công / Không thành công**. Có ít nhất 1 phiếu *Không thành công* là **Nhiệm vụ thất bại**, ngược lại **Nhiệm vụ thành công** (ẩn số phiếu và người chọn).
4. Nếu có người thoát hoặc rớt mạng, chấm trạng thái chuyển sang xám — Host có thể bấm `×` để xoá người cũ hoặc bấm **Huỷ lượt bỏ phiếu** khi cần.

## Tự host bản riêng
1. Tạo project **Firebase Realtime Database** (nên dùng gói miễn phí Spark) và lấy `firebaseConfig`.
2. Điền cấu hình vào file `firebase-config.js`.
3. Thiết lập **Database Rules** (dùng `.validate` giới hạn dữ liệu hợp lệ) và giới hạn **HTTP referrer** cho API key trong Google Cloud Console theo domain của bạn.
4. Bật **GitHub Pages** trên nhánh `main` → thư mục `/ (root)`.

## Ghi chú
- Hỗ trợ chạy trực tiếp khi mở file `index.html` (nhờ Firebase Compat SDK).
- Dự kiến nâng cấp sau: tuỳ chọn cần 2 phiếu *Không thành công* cho nhiệm vụ 4 khi chơi từ 7 người.
