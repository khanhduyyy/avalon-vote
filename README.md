# Avalon Vote — Web bỏ phiếu realtime

Web tĩnh (HTML / CSS / JS thuần) giúp chơi board game **Avalon** nhanh hơn, không cần xào token lập đội hay thẻ nhiệm vụ. Có thể host miễn phí trên **GitHub Pages** và dùng **Firebase Realtime Database** để đồng bộ realtime + tự kết nối lại khi rớt mạng.

## Tính năng hiện tại
- **Tạo phòng & Danh sách phòng realtime** (người tạo phòng là **Host**).
- **Nhập tên khi vào phòng**, tự lưu phiên trên trình duyệt: lỡ tắt màn hình, refresh hoặc rớt mạng đột ngột thì mở lại web sẽ **tự động vào lại đúng phòng cũ** (kể cả Host).
- **2 nút điều khiển chỉ dành cho Host**:
  - **Bỏ phiếu lập đội**: Tất cả người chơi cùng chuyển sang màn hình **Chấp thuận / Từ chối**. Đủ phiếu sẽ hiện popup **Lập đội thành công** (khi `Chấp thuận > Từ chối`) hoặc **Lập đội thất bại**. Chỉ hiện kết quả thành công/thất bại, ẩn toàn bộ số phiếu và người chọn.
  - **Làm nhiệm vụ**: Host chọn checklist những người tham gia rồi bấm **OK**. Chỉ những người được chọn mới thấy 2 nút **Thành công / Không thành công**. Có ít nhất 1 phiếu *Không thành công* → **Nhiệm vụ thất bại**; tất cả thành công → **Nhiệm vụ thành công**. Ẩn số phiếu và người chọn.
- **Xử lý khi có người rời/rớt mạng**:
  - Rớt mạng tạm thời chỉ chuyển chấm trạng thái sang xám (giữ nguyên quyền Host và phiếu đã chọn).
  - Host có thể bấm `×` để xoá người đã nghỉ hẳn hoặc bấm **Huỷ lượt bỏ phiếu** nếu cần làm lại.
  - Nếu Host bấm **Rời phòng**, quyền Host tự động chuyển sang người khác trong phòng.

---

## Cách cài đặt (~2 phút, miễn phí)

### Bước 1: Tạo Firebase Realtime Database
1. Vào [Firebase Console](https://console.firebase.google.com/) và đăng nhập Google.
2. Bấm **Create a project** (tắt Google Analytics cho nhanh).
3. Ở menu bên trái, vào **Build → Realtime Database → Create Database**.
4. Chọn region gần Việt Nam (ví dụ: **Singapore `asia-southeast1`**).
5. Chọn **Start in test mode** → **Enable**.

### Bước 2: Chỉnh Rules để database không hết hạn sau 30 ngày
Vào tab **Rules** của Realtime Database, dán đoạn này rồi bấm **Publish**:
```json
{
  "rules": {
    "rooms": {
      ".read": true,
      ".write": true
    }
  }
}
```
*(Phù hợp khi chơi vui cùng nhóm bạn bè.)*

### Bước 3: Lấy cấu hình dán vào `firebase-config.js`
1. Bấm biểu tượng bánh răng ⚙️ **Project Settings**.
2. Kéo xuống mục **Your apps**, bấm biểu tượng Web (`</>`), đặt tên bất kỳ rồi bấm **Register app**.
3. Copy object `firebaseConfig` (đảm bảo có dòng `databaseURL`).
4. Mở file `firebase-config.js` và thay các giá trị tương ứng vào `window.FIREBASE_CONFIG`.

### Bước 4: Host lên GitHub Pages
1. Tạo một repository mới trên GitHub và upload 5 file trong thư mục này (`index.html`, `styles.css`, `app.js`, `firebase-config.js`, `README.md`).
2. Vào **Settings → Pages**.
3. Ở mục **Source**, chọn **Deploy from a branch** → nhánh `main` → thư mục `/ (root)` → **Save**.
4. Đợi ~1 phút, GitHub sẽ cấp link `https://<ten-ban>.github.io/<ten-repo>/` để gửi cho cả bàn cùng mở!

---

## Lưu ý nhỏ
- Mở thử trực tiếp trên máy tính bằng cách mở file `index.html` vẫn chạy bình thường (nhờ dùng Firebase Compat SDK).
- Có thể mở rộng thêm tuỳ chọn **"cần 2 phiếu Thất bại"** cho nhiệm vụ 4 khi chơi ≥ 7 người ở bản sau.
