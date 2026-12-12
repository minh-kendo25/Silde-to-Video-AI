<div align="center">

![Slide to Video AI — PowerPoint, giọng đọc và video demo trên cùng timeline](docs/images/cover-1.3.svg)

# Từ PowerPoint đến video thuyết trình có giọng đọc AI

**Nhập PowerPoint hoặc PDF, thêm lời thuyết minh, chèn clip demo và xuất MP4.**<br>
Dành cho video báo cáo đồ án, bài giảng và hướng dẫn sản phẩm.

[**⬇ Tải cho Windows**](https://github.com/minh-kendo25/Silde-to-Video-AI/releases/latest) · [Bắt đầu](#bắt-đầu-với-3-bước) · [Cắt trên timeline](#cắt-clip-ngay-trên-timeline) · [Hướng dẫn đầy đủ](docs/guide-vi.md) · [English](docs/README.en.md)

Windows 10/11 x64 · Có bộ cài, không cần Node.js · Dự án lưu trên máy

</div>

![Hướng dẫn nhập Speaker Notes khi mở Slide to Video AI 1.4.0 lần đầu](docs/images/guide-1.4-vi.png)

**Mới trong bản 1.4.0** · Hướng dẫn 8 bước có hoạt ảnh và con trỏ minh họa. Bấm **Hướng dẫn** để xem lại hoặc chuyển thẳng đến bước 4 và 5 để lấy, lưu và kiểm tra Gemini API key.

## Bạn có slide. Giờ biến nó thành một video.

Đã có PowerPoint và nội dung thuyết trình? Dùng **Speaker Notes** làm lời đọc, tạo giọng AI cho từng slide, rồi ghép cùng clip quay màn hình trong một dự án. Nghe thử, căn lại thời điểm và xuất video để chia sẻ.

| Bạn muốn làm gì? | Slide to Video AI hỗ trợ |
| --- | --- |
| **Làm video báo cáo đồ án** | Kết hợp slide giới thiệu, lời thuyết minh và clip demo phần mềm. |
| **Chuyển bài giảng thành video** | Sửa lời đọc từng slide, tạo voice và xuất MP4 để gửi người học. |
| **Làm video hướng dẫn sản phẩm** | Thêm clip thao tác sau phần slide và căn audio trên timeline. |
| **Sửa lại một đoạn thuyết minh** | Tạo lại audio của slide cần sửa, nghe thử rồi xuất lại video. |

## Bắt đầu với 3 bước

### 1. Cài ứng dụng và nhập tài liệu

Trong [bản phát hành mới nhất](https://github.com/minh-kendo25/Silde-to-Video-AI/releases/latest), tải tệp **Slide-to-Video-AI-Setup-…-x64.exe** ở mục **Assets**. Cài và mở ứng dụng, rồi chọn **Nhập PPTX / PDF**. Có thể đổi giao diện giữa tiếng Việt và tiếng Anh ở góc trên.

Lần đầu, nên thử một bài ngắn 2–3 slide. Nếu chưa viết Speaker Notes trong PowerPoint, bạn có thể thêm lời thuyết minh trực tiếp trong tool.

### 2. Thêm lời đọc và nghe thử

Chọn **Lời đọc** để kiểm tra Speaker Notes hoặc nhập nội dung thuyết minh cho từng slide. Bấm **Kết nối Gemini** để thêm key, sau đó bấm **Tạo giọng cho slide này**. [Hướng dẫn lấy key](docs/guide-vi.md#kết-nối-gemini-api-key)

### 3. Căn nội dung và xuất MP4

Chọn **Xem thử** để kiểm tra hình và tiếng, rồi chọn **Xuất MP4**. Để thêm clip demo, mở **Chỉnh sửa nâng cao → Media → Thêm video**.

> **Cần gì để dùng?** Giọng đọc AI cần mạng và Gemini API key riêng; quyền truy cập, quota và chi phí phụ thuộc tài khoản Google. Không có key, bạn vẫn có thể chỉnh slide và xuất video với audio đã có. Khuyến nghị dùng PowerPoint và cài đủ font để kết xuất sát bản gốc. [Xem yêu cầu và giới hạn](docs/guide-vi.md#cài-đặt).

## Cắt clip ngay trên timeline

Trong **Chỉnh sửa nâng cao**, kéo vạch xanh đến chỗ cần cắt. Nhấp phải vào clip lời đọc (xanh lá) hoặc video (tím), rồi chọn **Tách tại vạch thời gian**. Bạn cũng có thể chọn clip và bấm **Tách clip** trên thanh timeline.

Để bỏ một đoạn giữa, tách tại hai đầu của đoạn rồi nhấp phải vào đoạn đó và chọn **Xóa đoạn này**. Menu cũng có tùy chọn cắt phần trước hoặc sau vạch. Với slide, menu chuột phải cho phép rút ngắn hoặc xóa slide cùng lời đọc. [Xem hướng dẫn timeline](docs/guide-vi.md#bước-5--căn-timeline).

![Menu chuột phải trên clip lời đọc với các lệnh tách, cắt và xóa đoạn trong bản 1.3.0](docs/images/editor-1.3-timeline.jpg)

## Những công cụ có sẵn

- **Lời đọc theo từng slide:** lấy từ Speaker Notes hoặc sửa trực tiếp; chọn giọng, tốc độ, phong cách và khoảng nghỉ; tải WAV hoặc ZIP audio.
- **Clip demo và hiệu ứng:** chèn clip sau slide hoặc phát thay hình slide. Trên Windows có PowerPoint, có thể dùng PowerPoint để kết xuất hiệu ứng gốc thành clip.
- **Chỉnh chữ và hình:** sửa ô chữ đã tách từ PPTX, gồm font, cỡ, màu và vị trí. Mỗi trang PDF nhập trực tiếp thành một slide ảnh.
- **Xuất theo nhu cầu:** MP4 ở 720p, 1080p hoặc 4K; xuất cả bài hoặc riêng một slide.
- **Lưu dự án trên máy:** mở lại để làm tiếp. Khi tạo giọng AI, nội dung lời đọc được gửi tới Gemini để xử lý.
- **Cập nhật Windows** từ bản 1.4.0 bằng cách bấm số phiên bản dưới tên ứng dụng rồi chọn **Kiểm tra cập nhật → Tải bản cập nhật**. Sau khi ứng dụng xác minh tệp, bấm **Đóng và cài cập nhật**.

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
