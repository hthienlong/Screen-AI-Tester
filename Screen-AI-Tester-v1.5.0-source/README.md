# Screen AI Tester v1.2.0

**Screen AI Tester** là ứng dụng trợ lý AI trên desktop Windows 10/11 giúp bạn chụp toàn màn hình hoặc khoanh vùng màn hình bằng **phím tắt toàn cục** hoặc **nút chuột hông (M4 / M5 / M3)**, gửi ảnh trực tiếp tới **Google Gemini API** hoặc **Anthropic Claude API**, phân tích câu hỏi và hiển thị đáp án cùng giải thích ngay trên một **Lớp phủ nổi (Floating Overlay)** luôn trên cùng mà không cần chuyển cửa sổ khỏi Chrome, Edge, VS Code, PDF hay Microsoft Office.

---

## Tính năng chính

- **Chụp toàn màn hình & Chụp vùng chọn đa màn hình:**
  - Hỗ trợ nhiều màn hình và chuẩn **Windows Display Scaling** (`100%`, `125%`, `150%`, `200%`).
  - Tự động ẩn sạch lớp phủ chọn vùng và lớp phủ kết quả trước khi chụp — tuyệt đối không dính lớp phủ vào ảnh.
- **Hệ thống phím tắt & chuột toàn cục hợp nhất:**
  - Phím tắt mặc định: `F8`, `Shift + F8`, `F9`, `F10`.
  - Nút chuột toàn cục mặc định: `M4 (Back)`, `M5 (Forward)`, `M3 (Middle)` thông qua tiến trình Win32 `WH_MOUSE_LL` siêu nhẹ (12 KB).
  - Hỗ trợ **Exclusive Mode** (chặn hành vi Back/Forward của trình duyệt khi bấm M4/M5) và **Pass-through Mode**.
  - Tuỳ chỉnh tự do (`Bind` / `Rebind` / `Unbind` / `Reset`), phát hiện xung đột trùng phím/chuột và kiểm tra phần cứng chuột trực tiếp (`Test Mouse Input`).
- **Tích hợp Google Gemini AI (BYOK — Bring Your Own Key):**
  - Tự động tải danh sách mô hình Gemini đang khả dụng trực tiếp từ Google AI Studio theo API Key của bạn.
  - Ép đầu ra **JSON có cấu trúc** (`responseSchema`) + xác thực bằng `zod`, hỗ trợ Tiếng Việt & Tiếng Anh cho Trắc nghiệm, Đúng/Sai, Điền khuyết, Toán, Lập trình/DSA.
  - Quản lý request chặt chẽ (chỉ xử lý 1 request tại 1 thời điểm, hỗ trợ huỷ `F9`/`M3`, chống kết quả cũ ghi đè kết quả mới).
- **Lớp phủ nổi (Floating Overlay) & System Tray:**
  - Luôn nổi trên cùng (`Always-on-top`), không cướp focus ứng dụng đang mở, kéo thả vị trí, đổi kích thước, chỉnh độ mờ (Opacity `15%–100%`), chế độ tinh gọn ở góc màn hình, Sáng/Tối.
  - Tự động đóng sau 5 giây (tuỳ chỉnh 2–30s hoặc tắt), bấm chuột phải để ẩn nhanh, đồng hồ chỉ bắt đầu đếm ngược **sau khi** có kết quả thành công.
  - Chạy nền qua **System Tray** khi đóng cửa sổ chính và có nút **Bật / Tắt Trợ lý** nhanh.
- **Tự động kiểm tra & Cập nhật 1-Click qua GitHub Releases:**
  - Tự động kiểm tra bản phát hành mới âm thầm mỗi khi khởi động ứng dụng (hoặc kiểm tra thủ công trong mục **Giới thiệu**).
  - Hiển thị chi tiết nội dung thay đổi (*Release Notes*) và tải trực tiếp bộ cài mới với thanh tiến trình — bản Cài đặt sẽ tự chạy trình nâng cấp và thoát bản cũ sạch sẽ.

---

## 1. Cài đặt (Windows 10 / 11 — 64-bit)

Người dùng cuối **không cần cài đặt Node.js**. Bạn có thể chọn 1 trong 2 phiên bản trong thư mục `release/`:

### Cách A: Bản Cài đặt — `Screen-AI-Tester-Setup.exe` (Khuyên dùng)
1. Chạy file `Screen-AI-Tester-Setup.exe`.
2. Nếu Windows SmartScreen hiện cảnh báo *"Windows protected your PC"* (do ứng dụng cá nhân chưa ký chứng chỉ thương mại), chọn **More info** -> **Run anyway**.
3. Chọn thư mục cài đặt (không cần quyền Administrator) -> nhấn **Install**.
4. Mở ứng dụng từ biểu tượng trên **Desktop** hoặc **Start Menu**.
5. Khi muốn gỡ bỏ: mở **Windows Settings -> Apps -> Installed apps -> Screen AI Tester -> Uninstall**.

### Cách B: Bản Di động — `Screen-AI-Tester-Portable.zip`
1. Giải nén file `Screen-AI-Tester-Portable.zip` vào bất kỳ thư mục nào có quyền ghi (VD: `D:\Apps\Screen-AI-Tester\`).
2. Chạy trực tiếp `Screen AI Tester.exe`.
3. Toàn bộ cấu hình (`settings.json`, `secrets.dat`) được lưu ngay trong thư mục `./data/` cạnh file `.exe` nhờ tệp đánh dấu `portable.flag`.

> **Lưu ý quan trọng về chế độ Portable & Bảo mật DPAPI:**
> - API Key được mã hoá bằng **Windows DPAPI (`Electron safeStorage`)** gắn chặt với tài khoản đăng nhập Windows hiện tại.
> - Vì lý do bảo mật, nếu bạn sao chép thư mục Portable sang một máy Windows khác (hoặc đăng nhập tài khoản Windows khác), tệp `secrets.dat` cũ sẽ **không thể giải mã** trên máy mới. Ứng dụng sẽ nhận biết việc này êm ái và mời bạn nhập lại Gemini API Key trên máy mới (các cài đặt phím tắt, chuột và lớp phủ trong `settings.json` vẫn giữ nguyên).

---

## 2. Cấu hình Gemini API Key

1. Lấy API Key miễn phí hoặc trả phí tại **Google AI Studio**: https://aistudio.google.com/apikey
2. Mở Screen AI Tester lần đầu -> màn hình **Welcome Wizard** sẽ xuất hiện (hoặc mở mục **Cấu hình AI** bên thanh trái).
3. Dán API Key của bạn vào ô nhập -> nhấn **Lưu API Key**.
4. Nhấn **Tải danh sách mô hình từ Google** -> chọn một mô hình dòng **Flash** (hoặc mô hình có hạn mức trên tài khoản của bạn) -> nhấn **Kiểm tra kết nối**.

### Bảo mật & Quyền riêng tư
- Ứng dụng không nhúng API Key của nhà phát triển; mỗi người dùng dùng API Key cá nhân.
- API Key được mã hoá bằng Windows DPAPI, chỉ giải mã trong Main Process và không bao giờ gửi sang Renderer hay ghi ra log.
- Ảnh chụp màn hình được gửi trực tiếp từ máy bạn tới Google Gemini API để phân tích, không qua máy chủ trung gian và **không tự lưu ảnh hay lịch sử câu hỏi** xuống ổ cứng.
- **Giới hạn bảo mật cục bộ:** Windows DPAPI bảo vệ khóa khỏi người dùng khác trên cùng máy hoặc sao chép tệp sang máy khác, nhưng không thể chống lại phần mềm độc hại đã chạy cùng quyền tài khoản Windows hiện tại.

---

## 3. Phím tắt Bàn phím mặc định

| Phím tắt | Chức năng |
|---|---|
| `F8` | Chụp toàn màn hình & phân tích AI |
| `Shift + F8` | Mở lớp phủ chọn vùng chụp (`Enter` xác nhận, `Esc` huỷ) |
| `F9` | Đóng lớp phủ kết quả ngay lập tức (hoặc huỷ yêu cầu đang chạy) |
| `F10` | Ẩn / Hiện lại lớp phủ kết quả gần nhất |

Bạn có thể đổi phím, thêm nhiều phím cho cùng một chức năng hoặc đặt lại mặc định tại mục **Phím tắt & Chuột**.

---

## 4. Nút chuột toàn cục (M4 / M5 / M3)

| Nút chuột mặc định | Chức năng |
|---|---|
| `M4 (Back)` | Chụp toàn màn hình |
| `M5 (Forward)` | Chụp vùng chọn |
| `M3 (Middle)` | Đóng lớp phủ / Huỷ yêu cầu |

### Hai chế độ hoạt động chuột:
- **Exclusive Mode (Độc quyền — Mặc định):** Chặn hành vi gốc của nút chuột đã gán -> bấm `M4` / `M5` khi đang dùng Chrome hoặc Edge sẽ **không làm trình duyệt lùi/tiến trang**. *(An toàn: Chuột trái `LMB` và chuột phải `RMB` luôn được giữ nguyên hành vi click gốc để tránh khoá thao tác Windows.)*
- **Pass-through Mode (Cho đi qua):** Vẫn kích hoạt Screen AI Tester nhưng giữ nguyên hành vi chuột gốc của hệ thống.

Để gán nút mới: vào **Phím tắt & Chuột** -> nhấn **+ Gán chuột (Bind)** -> nhấn nút chuột muốn dùng -> nhấn **Xác nhận & Lưu**.

---

## 5. Hướng dẫn Chụp màn hình

- **Chụp toàn màn hình (`F8` / `M4`):** Tự động chụp màn hình đang đặt con trỏ chuột (hoặc màn hình bạn cố định trong mục **Chụp màn hình**), giữ sắc nét theo độ phân giải vật lý (DPI Scaling).
- **Chụp vùng chọn (`Shift + F8` / `M5`):**
  1. Lớp phủ trong suốt xuất hiện trên tất cả màn hình.
  2. Giữ chuột trái kéo khoanh vùng câu hỏi cần giải (có thể kéo lại để chỉnh).
  3. Bấm **`Enter`** (hoặc nút **Chụp**) để xác nhận; bấm **`Esc`** (hoặc `F9`/`M3`) để huỷ.
  4. Lớp phủ tự động ẩn hoàn toàn trước khi chụp ảnh và cắt đúng tọa độ pixel vật lý.

---

## 6. Cài đặt & Khay hệ thống (System Tray)

- **Lớp phủ nổi:** Chọn vị trí (4 góc hoặc kéo thả tuỳ chỉnh), chỉnh độ mờ (`50%–100%`), kích thước, thời gian tự đóng (`2–30s` hoặc tắt), bật/tắt Giải thích và Độ tin cậy. Bấm **Ghim** trên lớp phủ để tạm dừng đếm ngược tự đóng.
- **Giao diện & Hệ thống (Giới thiệu):** Đổi chế độ **Tối / Sáng / Hệ thống**, chỉnh **UI Scale (`90%–125%`)**, mở thư mục dữ liệu cấu hình.
- **System Tray:** Bấm dấu `X` cửa sổ chính sẽ thu nhỏ ứng dụng vào khay hệ thống (góc dưới phải Taskbar) để tiếp tục dùng phím tắt & chuột ở nền. Để thoát hẳn ứng dụng, chuột phải biểu tượng khay hệ thống -> **Thoát hoàn toàn**.

---

## 7. Build từ mã nguồn (Dành cho lập trình viên)

### Yêu cầu môi trường
- Windows 10 / 11 (64-bit)
- Node.js 20+ / 22 LTS (`node -v`, `npm -v`)
- `.NET Framework 4.x` (`csc.exe` có sẵn trên mọi máy Windows 10/11 để biên dịch `mouse-hook-helper.exe`)

### Các lệnh chính

```powershell
cd d:\Long\anti\screen-ai-tester

# 1. Cài đặt thư viện
npm install

# 2. Kiểm tra kiểu TypeScript
npm run typecheck

# 3. Biên dịch toàn bộ (Mouse Hook Helper + Main + Preload + Renderer)
npm run build

# 4. Chạy bộ kiểm thử tự động (25 unit & integration tests)
npm test

# 5. Chạy ứng dụng từ mã nguồn
npm start

# 6. Đóng gói bản Installer (.exe) và Portable (.zip) vào thư mục release/
npm run dist
```

---

## 8. Xử lý sự cố (Troubleshooting)

- **Lỗi `404 MODEL_UNAVAILABLE`:** Google vừa thay đổi/ngừng hỗ trợ mã mô hình cũ. Vào **Cấu hình AI** -> bấm **Tải danh sách mô hình từ Google** -> chọn một mô hình mới đang hoạt động.
- **Lỗi `429 QUOTA_EXCEEDED` / `RATE_LIMIT`:** Mô hình bạn chọn (VD: bản Pro/Flagship) không có hạn mức miễn phí hoặc bạn đã dùng hết lượt miễn phí trong phút/ngày. Hãy đổi sang mô hình dòng **Flash** hoặc kiểm tra hạn mức tại Google AI Studio.
- **Lỗi `503 SERVICE_OVERLOADED`:** Máy chủ Google Gemini đang quá tải tạm thời. Chờ vài giây rồi bấm **Thử lại**, hoặc chuyển sang mô hình Flash khác.
- **M4/M5 hoặc phím tắt không hoạt động trên một số ứng dụng đặc biệt (Task Manager, app chạy quyền Admin):** Đây là cơ chế bảo mật **UIPI của Windows** ngăn ứng dụng quyền thường đọc/chặn input khi cửa sổ đang mở chạy quyền Administrator. Nếu cần dùng trên cửa sổ quyền Admin, hãy chạy Screen AI Tester bằng **Run as administrator**.
- **Lớp phủ nổi không hiện đè lên game Fullscreen:** Các game chạy chế độ DirectX Exclusive Fullscreen bỏ qua trình quản lý cửa sổ Windows DWM. Hãy chuyển game sang chế độ **Borderless Windowed**.
- **Windows SmartScreen hoặc Antivirus cảnh báo file mới cài:** Do ứng dụng chưa ký chứng chỉ Code Signing thương mại và có tiến trình `mouse-hook-helper.exe` dùng Windows Hook chuẩn (`WH_MOUSE_LL`). Bạn có thể kiểm tra mã nguồn mở trực tiếp trong `native/mouse-hook-helper/Program.cs` và tự biên dịch lại bằng `npm run build:helper`.
