# Hướng dẫn Slide to Video AI

[← Giới thiệu và tải ứng dụng](../README.md) · [English](README.en.md)

[Cài đặt](#cài-đặt) · [API key](#kết-nối-gemini-api-key) · [Cách sử dụng](#cách-sử-dụng) · [Xử lý lỗi](#xử-lý-lỗi-thường-gặp)

## Cài đặt

### Windows: bộ cài EXE

Mở [bản phát hành mới nhất](https://github.com/minh-kendo25/Silde-to-Video-AI/releases/latest) và tải **Slide-to-Video-AI-Setup-…-x64.exe** trong mục **Assets**. Nhấp đúp để cài, rồi mở **Slide to Video AI** trên Desktop hoặc Start Menu.

- Không cần cài Node.js, npm hoặc FFmpeg; không phải giữ cửa sổ terminal mở.
- Nhấn **API key** trong tool để nhập key của riêng bạn. Bộ cài không chứa key, slide hay video của người phát triển.
- Dự án và key lưu tại **`%APPDATA%/slide-to-video-ai/data`**. Sao lưu thư mục này trước khi chuyển máy; không gửi nó cho người khác vì có thông tin riêng.
- Bản desktop có kho dữ liệu riêng với bản chạy mã nguồn. Để chuyển dữ liệu cũ, đóng cả hai bản rồi sao chép thư mục `data` cũ vào vị trí trên; chỉ thực hiện khi kho đích trống hoặc đã được sao lưu.
- Vẫn cần mạng khi gọi AI. Khuyến nghị cài PowerPoint và các font của bài để kết xuất sát bản gốc.
- Bộ cài hiện chưa có chứng thư ký mã. Windows có thể hiện cảnh báo nhà phát hành chưa xác định; kiểm tra nguồn tải trước khi chạy.

### Chạy từ mã nguồn

### 1. Chuẩn bị máy

| Thành phần | Yêu cầu |
| --- | --- |
| **Node.js** | Cài [Node.js 22.12 hoặc mới hơn](https://nodejs.org/), kèm npm. |
| **Trình duyệt** | Chrome hoặc Edge phiên bản gần đây. |
| **PowerPoint** | Khuyến nghị trên Windows để kết xuất sát bố cục gốc. Máy không có PowerPoint dùng các phương án dự phòng của tool. |
| **Font của bài trình chiếu** | Cài các font sử dụng trong PPTX để hạn chế thay font hoặc xuống dòng khác. |
| **Kết nối mạng** | Cần khi cài thư viện, lấy key và gọi Gemini. |

FFmpeg được cài qua dependency `ffmpeg-static`. Nếu quá trình tải binary bị chặn, cài FFmpeg hệ thống và bảo đảm gọi được lệnh `ffmpeg`. LibreOffice và Ghostscript là các thành phần tùy chọn cho luồng kết xuất dự phòng. Bố cục có thể khác giữa các engine, nhất là với font thiếu hoặc đồ họa phức tạp.

### 2. Tải mã nguồn

**Dùng Git:**

```bash
git clone https://github.com/minh-kendo25/Silde-to-Video-AI.git slide-to-video-ai
cd slide-to-video-ai
```

**Không dùng Git:** tại trang repository, chọn **Code → Download ZIP**, giải nén rồi mở thư mục có `package.json`.

### 3. Chạy tool

**Windows, cách đơn giản:** nhấp đúp `START-WINDOWS.cmd`.

- Lần đầu script tự chạy `npm ci` để cài thư viện. Chờ cài xong và máy chủ khởi động.
- Mở **[http://localhost:3000](http://localhost:3000)**.
- Những lần sau chạy lại cùng tệp. Giữ cửa sổ terminal mở trong lúc dùng tool; nhấn **Ctrl+C** để dừng.

**Hoặc dùng terminal trên Windows/macOS/Linux:**

```bash
npm ci
npm run dev
```

> Không cần tạo `.env` để bắt đầu. Nhập API key bằng nút **API key** trong giao diện. Không có key vẫn có thể chỉnh slide và xuất video với audio đã có.

## Kết nối Gemini API key

Mở **Hướng dẫn** trên thanh công cụ. Chọn bước 4 để xem cách lấy key hoặc bước 5 để thực hành kết nối. Bạn cũng có thể mở hướng dẫn bằng hoạt ảnh ngay trong cửa sổ kết nối Gemini.

1. Đăng nhập bằng tài khoản Google của bạn trên [trang API Keys của Google AI Studio](https://aistudio.google.com/apikey).
2. Nếu có sẵn key, bấm biểu tượng sao chép cạnh key. Nếu cần key mới, bấm **Create API key**, đặt tên, chọn hoặc tạo dự án Google Cloud rồi xác nhận và sao chép key.
3. Nếu dự án hiện có chưa xuất hiện, vào **Dashboard → Projects → Import projects**, chọn dự án và quay lại **API Keys**.
4. Trong ứng dụng, chọn **Kết nối Gemini**, dán key vào ô dành cho API key và chọn **Lưu key**. Giữ key riêng tư khi chia sẻ bài thuyết trình.
5. Bấm **Kiểm tra** bên cạnh key vừa lưu. Khi kết nối hợp lệ, đóng cửa sổ và tạo thử giọng cho một slide.

![Màn hình nhập key riêng và hướng dẫn mở Google AI Studio](images/api-key-setup.png)

Key đã lưu chỉ hiển thị bốn ký tự cuối. Có thể thêm nhiều key hoặc xóa key trong giao diện. Khi một key chạm hạn mức, bộ chọn key hiện có hỗ trợ chuyển sang key khác còn sử dụng được; không bảo đảm mọi yêu cầu đều hoàn tất nếu các key cùng hết quota.

**Lưu ý về tài khoản Google:** kiểm tra kết nối thành công chưa bảo đảm tài khoản được cấp quyền cho mọi model TTS. Quyền model, khu vực, xác minh dự án, quota và billing phụ thuộc Google. Có thể phát sinh phí theo mức sử dụng. Xem [hướng dẫn API key chính thức](https://aistudio.google.com/docs/api-key) và kiểm tra hạn mức trước khi tạo voice hàng loạt.

## Cách sử dụng

Lần đầu mở ứng dụng, bạn sẽ thấy 8 bước minh họa bằng con trỏ. Có thể tạm dừng hoặc xem lại từng thao tác. Bấm **Hướng dẫn** để mở lại, rồi bấm số bước để chuyển thẳng đến phần cần xem.

Ở chế độ cơ bản, làm theo **Nhập tài liệu → Lời đọc → Xem thử → Xuất MP4**. Mở **Chỉnh sửa nâng cao** để dùng timeline, thêm video, sửa chữ và đặt hiệu ứng. Công tắc **English / Tiếng Việt** ở góc trên đổi ngôn ngữ giao diện. Ngôn ngữ giọng đọc được chọn riêng.

### Bước 1 — Nhập PowerPoint hoặc PDF

- Trong PowerPoint, chọn slide, bấm **Notes / Ghi chú** ở thanh dưới cùng và nhập những câu muốn AI đọc vào khung dưới slide. Lặp lại cho từng slide rồi lưu tệp PPTX. Chữ trên mặt slide chỉ dùng để trình chiếu.
- Nếu dùng PDF hoặc chưa viết Speaker Notes, sau khi nhập hãy chọn từng slide và điền vào ô **Lời đọc → Nội dung thuyết minh**. Khi tạo giọng hàng loạt, ứng dụng bỏ qua các slide có lời trống.
- Chọn **Nhập PPTX / PDF**. Giới hạn tải lên là **200 MB**. Bật **Tách đối tượng và tạo hiệu ứng mới cho PowerPoint** nếu muốn app tự tạo chuyển động cho các đối tượng đã tách.
- Mỗi trang PDF thành một slide ảnh, tối đa **200 trang**. Sau khi nhập, bạn có thể thêm lời đọc và video như với slide PowerPoint. Trên Windows, ứng dụng dùng bộ đọc PDF của hệ điều hành. Trên hệ khác, cài Poppler hoặc Ghostscript.
- Chọn slide trong danh sách bên trái. Có thể sửa hoặc bổ sung lời đọc trực tiếp trong tool.

### Bước 2 — Chỉnh slide và chữ

- Vào **Slide** để đặt số giây hiển thị trước video demo. Phạm vi thời lượng riêng là **0,5–600 giây**; chọn **Tự động** để trở về cách tính theo voice và khoảng chờ.
- Vào **Chữ**, chọn textbox trên canvas hoặc trong danh sách **Ô chữ**, rồi sửa nội dung, font, màu, cỡ và căn lề.
- Kéo mép khung để di chuyển, kéo tay nắm để đổi kích thước. Thay đổi tự lưu theo dự án.
- Rê chuột lên tiêu đề hoặc tên tệp bị rút gọn để đọc đầy đủ. Dùng biểu tượng thùng rác cạnh tên slide để xóa slide cùng lời đọc và video gắn với slide.
- Chữ đã nằm trong ảnh/PDF không thể chỉnh như textbox. Với slide phức tạp, có thể xuất PDF từ PowerPoint rồi vào **Media → Nhập PDF ảnh slide** để thay ảnh kết xuất.

### Bước 3 — Tạo và chỉnh voice

1. Vào **Voice**, kiểm tra nội dung **Speaker Notes**.
2. Mở **Thiết lập giọng đọc** để chọn giọng, ngôn ngữ, tốc độ, phong cách và khoảng nghỉ. Có thể dùng cấu hình toàn bài hoặc riêng từng slide.
3. Chọn **Tạo Audio** và phát thử. Muốn tạo nhiều slide, dùng **Tạo voice còn thiếu / cần cập nhật**; tùy chọn tạo lại toàn bộ nằm trong phần hàng loạt.
4. Nếu sửa lời sau khi đã tạo voice, audio sẽ cần cập nhật. Tạo lại voice để âm thanh khớp lời mới.
5. Tải riêng WAV hoặc tải tất cả audio dưới dạng ZIP khi cần.

### Bước 4 — Thêm video demo

- Chọn slide rồi vào **Media → Thêm video**. Hỗ trợ MP4, WebM, MOV, M4V, tối đa **150 MB và 30 phút/clip**.
- Video phát **sau phần trình bày của slide**; phần màu tím trên timeline là clip demo.
- Bật **Dùng video thay hình slide** để phát clip từ đầu slide. Với PPTX, **Media → Dùng animation PowerPoint** nhờ PowerPoint trên Windows kết xuất hiệu ứng gốc thành clip. Với hiệu ứng theo lần bấm, hãy ghi thời gian trình chiếu trong PowerPoint trước nếu cần giữ nhịp.
- Dùng **Xem trên timeline**, **Thay video**, **Gỡ video khỏi slide** và **Tắt âm thanh video** để quản lý clip. Nếu giữ tiếng video đồng thời với voice, hai nguồn âm thanh có thể phát cùng lúc.
- Video demo thuộc dự án trong tool và MP4 xuất ra; thao tác này không nhúng clip vào PPTX gốc.

### Bước 5 — Căn timeline

1. Kéo vạch xanh đến điểm cần cắt.
2. Nhấp phải vào clip lời đọc hoặc video, rồi chọn **Tách tại vạch thời gian**. Bạn cũng có thể chọn clip rồi bấm **Tách clip** trên thanh timeline.
3. Để bỏ một đoạn giữa, tách ở hai đầu rồi nhấp phải vào đoạn cần bỏ và chọn **Xóa đoạn này**. Xóa một đoạn lời đọc để lại khoảng trống và giữ nguyên vị trí các đoạn còn lại.

Menu chuột phải còn có **Cắt phần trước vạch**, **Cắt phần sau vạch** và tùy chọn khôi phục. Với slide tĩnh, dùng **Rút ngắn slide đến vạch** hoặc **Xóa slide và lời đọc**.

| Thao tác | Cách làm |
| --- | --- |
| Tua đến vị trí bất kỳ | Kéo đầu vạch xanh hoặc nhấn giữ và kéo trên thước thời gian. |
| Đổi độ dài phần slide | Kéo tay nắm xanh ở cuối phần slide; không làm cắt hay dời voice hiện có. |
| Di chuyển voice | Kéo thân clip xanh lá. |
| Cắt / khôi phục voice | Kéo mép trái/phải của clip xanh lá, tối đa trong độ dài file nguồn. |
| Nhập thời gian cho voice chưa tách | Mở **Voice → Vị trí và cắt track voice**. |
| Kéo ra ngoài vùng đang thấy | Giữ chuột sát mép, timeline tự cuộn. |
| Hủy thao tác đang kéo | Nhấn **Esc** trước khi thả chuột. |
| Xem toàn bộ bài | Chọn **Vừa khung**, hoặc dùng thanh zoom. |
| Tăng không gian chỉnh track | Kéo đường phân cách phía trên timeline. |

Voice và hình ảnh có thời lượng độc lập. Voice có thể chạy qua video demo hoặc sang slide khác; các voice chồng thời gian nằm trên nhiều hàng và được trộn khi xuất. Nếu voice kéo dài quá phần hình, khung hình cuối được giữ tới hết voice. Không thể kéo voice dài hơn file nguồn; cần viết thêm lời và tạo lại audio nếu muốn có nội dung dài hơn.

### Bước 6 — Xem trước và xuất MP4

- Nhấn **Phát thử** để kiểm tra hình, lời đọc và video demo trên cùng timeline.
- Chọn hiệu ứng trong **Hiệu ứng**; tùy chọn chuyển cảnh và khoảng chờ nằm ở **Tùy chọn timeline** hoặc màn hình xuất video.
- Nhấn **Xuất video**, chọn **720p / 1080p / 4K**, chờ tiến trình hoàn tất rồi tải MP4.
- Muốn xuất riêng slide đang chọn, dùng **Xuất MP4 riêng slide** hoặc **Xuất MP4 slide** trong khu Voice.

> Tool tạo chuyển động theo các preset của editor. Không nên mặc định mọi animation, font hoặc hiệu ứng gốc của PowerPoint đều được tái hiện nguyên vẹn. Hãy phát thử trước khi xuất toàn bài.

## Lưu dữ liệu, cập nhật và chia sẻ

Dự án tự lưu trên máy chạy server. Mở lại tool và chọn dự án trên thanh trên cùng để làm tiếp.

```text
data/
├── projects/<id>/
│   ├── project.json      # Nội dung, tùy chọn và vị trí các track
│   ├── slides/           # Ảnh slide và các layer
│   ├── audio/            # WAV nguồn
│   ├── media/            # Video demo
│   └── exports/          # MP4 đã xuất
└── settings/
    └── ai-credentials.json  # Cấu hình key trên máy
```

- File key là cấu hình nhạy cảm trên máy server, tách khỏi bài thuyết trình; không lưu key trong localStorage của trình duyệt. Mặc định server chỉ lắng nghe `127.0.0.1` và màn hình key chỉ nhận yêu cầu từ máy chạy tool.
- Khi có cấu hình key trong giao diện, tool ưu tiên danh sách đó. Xóa key cá nhân cuối cùng sẽ tắt danh sách này, không tự chuyển về `.env`. Nếu chưa từng cấu hình bằng giao diện, cấu hình `.env` cũ vẫn được hỗ trợ.
- Để **sao lưu dự án**, sao chép thư mục dự án tương ứng trong `data/projects/` khi không có tác vụ ghi/xuất đang chạy. Giữ riêng bản sao key của chính bạn nếu cần khôi phục cấu hình.
- Để **cập nhật mã nguồn**, dừng server, sao lưu dữ liệu quan trọng, `git pull`, chạy lại `npm ci` nếu dependency thay đổi, rồi `npm run dev`. Không xóa `data/` khi cập nhật.
- Từ bản Windows 1.4.0, bấm số phiên bản dưới tên ứng dụng rồi chọn **Kiểm tra cập nhật → Tải bản cập nhật**. Chọn **Tải trong nền** để tiếp tục làm việc. Sau khi tải và xác minh xong, chọn **Đóng và cài cập nhật**. Chờ tác vụ tạo giọng hoặc xuất video hoàn tất trước khi cài.

**Gửi tool cho người khác:**

```bash
npm run share
```

Lệnh tạo ZIP sạch trong thư mục **Downloads**, gồm mã nguồn, ảnh hướng dẫn và README. Gói loại `.env`, key, `data/`, dự án/video/voice cá nhân, `node_modules/` và lịch sử Git. Người nhận giải nén, cài Node.js rồi chạy `START-WINDOWS.cmd` hoặc các lệnh cài đặt ở trên.

## Cấu hình tùy chọn

Chỉ cần `.env` nếu muốn thay đổi cổng hoặc giữ cách cấu hình key qua môi trường:

```env
PORT=3000
HOST=127.0.0.1
GEMINI_API_KEY=
# GEMINI_API_KEYS=your_first_key,your_second_key
```

Có thể bắt đầu từ `.env.example`. Không đưa key thật vào file mẫu hoặc commit `.env`. `npm run build` chỉ tạo frontend; để sử dụng đầy đủ API, cần chạy máy chủ Express của tool. `npm run preview` riêng lẻ không thay thế backend.

## Xử lý lỗi thường gặp

| Hiện tượng | Cách xử lý |
| --- | --- |
| Không nhận lệnh `node` / `npm`, hoặc Vite báo Node quá cũ | Cài Node.js 22.12+, mở lại terminal rồi chạy `node -v` và `npm -v`. |
| `npm ci` thất bại khi tải dependency/FFmpeg | Khắc phục mạng/proxy rồi chạy lại `npm ci` đến khi hoàn tất. FFmpeg hệ thống là phương án chạy dự phòng nếu binary đóng kèm không dùng được; kiểm tra bằng `ffmpeg -version`. |
| Cổng 3000 đang được sử dụng | Dừng phiên tool cũ hoặc đặt `PORT=3001` trong `.env`, rồi mở cổng tương ứng. |
| API trả 404 sau khi cập nhật code | Dừng server cũ và khởi động lại bằng `npm run dev`, sau đó F5 trình duyệt. |
| Không tạo được voice | Mở **API key → Kiểm tra**; xem quyền Gemini/TTS, xác minh dự án, quota và billing trong AI Studio. Đợi hết giới hạn hoặc dùng key hợp lệ khác khi được phép. |
| Chữ xuống dòng khác hoặc thiếu font | Cài font của PPTX, ưu tiên PowerPoint trên Windows, hoặc nhập PDF ảnh slide. |
| Audio không khớp với lời mới | Tạo lại voice sau khi sửa Speaker Notes; kiểm tra vị trí và điểm cắt của track. |
| Video có hai giọng/âm thanh chồng nhau | Kiểm tra các voice bị chồng và tùy chọn **Tắt âm thanh video** trong Media. |
| Xuất video chậm | Thử 720p, giảm chuyển động hoặc chọn **Tắt (Slide tĩnh)**; 4K và nhiều layer tốn nhiều thời gian hơn. |

## Dành cho lập trình viên

React + TypeScript + Vite + Tailwind ở frontend; Express + Node.js ở backend. Xử lý PPTX bằng JSZip, XML và các engine render; tạo voice bằng Gemini; xuất media bằng FFmpeg.

```bash
npm run lint        # Kiểm tra TypeScript
npm test            # Test render, media, audio, timeline và cấu hình key
npm run test:native # Tùy chọn: kiểm tra PowerPoint thật trên Windows
npm run build       # Build frontend
npm run share       # Tạo gói ZIP không có dữ liệu cá nhân
npm run desktop     # Mở bản desktop để phát triển
npm run desktop:pack # Tạo thư mục Windows app để kiểm tra
npm run desktop:dist # Tạo bộ cài Windows EXE (chạy trên Windows x64)
```

Bộ cài được ghi vào `Downloads/Slide-to-Video-AI-Windows`. Electron và FFmpeg được đóng kèm; `data`, `.env` và dự án cá nhân bị loại khỏi bộ cài. Dữ liệu desktop nằm trong thư mục AppData của người sử dụng, tách khỏi thư mục cài đặt.

```text
src/components/      Các khu công cụ, preview và timeline
src/hooks/           Chỉnh chữ trực tiếp và thao tác kéo timeline
src/utils/           Chuyển động, bố cục chữ và tọa độ timeline
src/services/api.ts  API client
server/             Import PPTX, voice, render, export và cấu hình key
desktop/            Cửa sổ desktop và vòng đời máy chủ cục bộ
scripts/            Đóng gói chia sẻ
tests/              Các ca kiểm tra tự động
docs/images/        Ảnh minh họa README
```

## English quick start

<details>
<summary><strong>Open the English guide</strong></summary>

1. Install **Node.js 22.12+**.
2. Clone this repository or download and extract its ZIP.
3. Run `START-WINDOWS.cmd` on Windows, or `npm ci` followed by `npm run dev`.
4. Open **http://localhost:3000**, select **API key**, and add your own key from [Google AI Studio](https://aistudio.google.com/apikey).
5. Import a PPTX, edit Speaker Notes, generate narration, add demo clips, adjust the independent tracks and export MP4.

Microsoft PowerPoint and the presentation's fonts are recommended for faithful rendering on Windows. Other platforms use fallback renderers, whose output may differ. FFmpeg is bundled through the npm dependency; a system installation can be used as fallback.

Keys and projects stay on the local server. Use `npm run share` to distribute the tool without credentials or personal project data. Gemini model access, quotas and any charges depend on your Google account and project.

</details>
