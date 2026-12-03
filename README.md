<div align="center">

![Slide to Video AI — PowerPoint, giọng đọc và video demo trên cùng timeline](docs/images/cover.svg)

# Từ PowerPoint đến video thuyết trình có giọng đọc AI

**Nhập slide, thêm lời thuyết minh, chèn clip demo và xuất MP4.**<br>
Dành cho video báo cáo đồ án, bài giảng và hướng dẫn sản phẩm.

[**⬇ Tải cho Windows**](https://github.com/minh-kendo25/Silde-to-Video-AI/releases/download/v1.0.0/Slide-to-Video-AI-Setup-1.0.0-x64.exe) · [Bắt đầu](#bắt-đầu-với-3-bước) · [Hướng dẫn đầy đủ](docs/guide-vi.md) · [English](docs/README.en.md)

Windows 10/11 x64 · Có bộ cài, không cần Node.js · Dự án lưu trên máy

</div>

![Giao diện thực tế: nhập PowerPoint, sửa lời đọc từng slide và căn audio trên timeline](docs/images/editor.png)

*Ảnh editor với bài thuyết trình FAMS: slide ở giữa, lời đọc bên phải, timeline ở phía dưới.*

## Bạn có slide. Giờ biến nó thành một video.

Đã có PowerPoint và nội dung thuyết trình? Dùng **Speaker Notes** làm lời đọc, tạo giọng AI cho từng slide, rồi ghép cùng clip quay màn hình trong một dự án. Nghe thử, căn lại thời điểm và xuất video để chia sẻ.

| Bạn muốn làm gì? | Slide to Video AI hỗ trợ |
| --- | --- |
| **Làm video báo cáo đồ án** | Kết hợp slide giới thiệu, lời thuyết minh và clip demo phần mềm. |
| **Chuyển bài giảng thành video** | Sửa lời đọc từng slide, tạo voice và xuất MP4 để gửi người học. |
| **Làm video hướng dẫn sản phẩm** | Thêm clip thao tác sau phần slide và căn audio trên timeline. |
| **Sửa lại một đoạn thuyết minh** | Tạo lại audio của slide cần sửa, nghe thử rồi xuất lại video. |

## Bắt đầu với 3 bước

### 1. Cài ứng dụng và nhập PowerPoint

[Tải bộ cài Windows (.exe)](https://github.com/minh-kendo25/Silde-to-Video-AI/releases/download/v1.0.0/Slide-to-Video-AI-Setup-1.0.0-x64.exe), cài rồi mở **Slide to Video AI**. Chọn **Nhập PPTX** để đưa bài của bạn vào editor.

Lần đầu, nên thử một bài ngắn 2–3 slide. Nếu chưa viết Speaker Notes trong PowerPoint, bạn có thể thêm lời thuyết minh trực tiếp trong tool.

### 2. Thêm lời đọc và nghe thử

Mở **API key** để thêm Gemini API key của bạn ([hướng dẫn lấy key](docs/guide-vi.md#kết-nối-gemini-api-key)). Vào **Voice**, kiểm tra lời thuyết minh, chọn giọng và nhấn **Tạo Audio** cho từng slide.

### 3. Căn nội dung và xuất MP4

Nếu có clip demo, thêm ở **Media → Thêm video**. Căn slide và voice trên timeline, nhấn **Phát thử**, rồi **Xuất video**. Bắt đầu với 720p để kiểm tra kết quả trước khi xuất bản độ phân giải cao hơn.

> **Cần gì để dùng?** Giọng đọc AI cần mạng và Gemini API key riêng; quyền truy cập, quota và chi phí phụ thuộc tài khoản Google. Không có key, bạn vẫn có thể chỉnh slide và xuất video với audio đã có. Khuyến nghị dùng PowerPoint và cài đủ font để kết xuất sát bản gốc. [Xem yêu cầu và giới hạn](docs/guide-vi.md#cài-đặt).

## Những công cụ có sẵn

- **Lời đọc theo từng slide:** lấy từ Speaker Notes hoặc sửa trực tiếp; chọn giọng, tốc độ, phong cách và khoảng nghỉ; tải WAV hoặc ZIP audio.
- **Timeline cho slide, video và voice:** kéo, di chuyển và cắt voice; đặt thời lượng slide; zoom để căn chính xác hơn.
- **Clip demo trong bài thuyết trình:** thêm video quay màn hình hoặc clip minh họa sau phần slide.
- **Chỉnh chữ và hình:** sửa textbox mà tool đọc được từ PPTX; thay ảnh slide hoặc nhập ảnh từ PDF.
- **Xuất theo nhu cầu:** MP4 ở 720p, 1080p hoặc 4K; xuất cả bài hoặc riêng một slide.
- **Lưu dự án trên máy:** mở lại để làm tiếp. Khi tạo giọng AI, nội dung lời đọc được gửi tới Gemini để xử lý.

Tool có các preset chuyển động riêng. Font, bố cục và animation PowerPoint có thể khác bản gốc; hãy phát thử trước khi xuất toàn bài. [Cách xử lý lỗi thường gặp](docs/guide-vi.md#xử-lý-lỗi-thường-gặp).

## Chạy từ mã nguồn

Cần **Node.js 22.12+**. Bản Windows cài bằng EXE ở trên không cần bước này.

```bash
git clone https://github.com/minh-kendo25/Silde-to-Video-AI.git slide-to-video-ai
cd slide-to-video-ai
npm ci
npm run dev
```

Mở **http://localhost:3000**. Trên Windows, cũng có thể nhấp đúp `START-WINDOWS.cmd` sau khi tải mã nguồn. Không cần tạo `.env` để bắt đầu; nhập key trong giao diện.

[Hướng dẫn cài đặt](docs/guide-vi.md#cài-đặt) · [Sử dụng chi tiết](docs/guide-vi.md#cách-sử-dụng) · [Sao lưu và cập nhật](docs/guide-vi.md#lưu-dữ-liệu-cập-nhật-và-chia-sẻ) · [Dành cho lập trình viên](docs/guide-vi.md#dành-cho-lập-trình-viên)

## Góp ý từ bài thuyết trình của bạn

Bạn đã thử làm video báo cáo, bài giảng hay demo sản phẩm? Cho mình biết bước nào còn khó dùng để mình cải thiện.

- [**Báo lỗi**](https://github.com/minh-kendo25/Silde-to-Video-AI/issues/new?template=bug_report.yml): mô tả các bước, kết quả mong đợi và lỗi gặp phải. Nếu đính kèm slide, hãy dùng bản mẫu đã bỏ thông tin riêng.
- [**Đề xuất tính năng**](https://github.com/minh-kendo25/Silde-to-Video-AI/issues/new?template=feature_request.yml): kể bạn đang làm loại video gì và muốn giảm thao tác nào.
- **Muốn đóng góp code?** Xem [hướng dẫn cho lập trình viên](docs/guide-vi.md#dành-cho-lập-trình-viên) và mở issue để trao đổi về thay đổi lớn.

Nếu tool hữu ích, một **⭐ trên GitHub** hoặc chia sẻ cho người đang cần làm video thuyết trình sẽ giúp dự án được biết đến hơn.
