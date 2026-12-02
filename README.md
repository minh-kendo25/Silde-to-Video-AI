<div align="center">

# 🎬 Slide to Video AI

**Chuyển đổi bài thuyết trình PowerPoint (`.pptx`) kèm Speaker Notes thành video thuyết trình MP4 hoàn chỉnh với giọng đọc AI tự nhiên**  
*Convert PowerPoint (`.pptx`) presentations with Speaker Notes into polished MP4 videos with natural AI voiceovers*

[Tiếng Việt](#-tiếng-việt) • [English](#-english)

</div>

---

## 🇻🇳 Tiếng Việt

### 📖 Giới thiệu
**Slide to Video AI** là ứng dụng web full-stack giúp chuyển đổi tệp PowerPoint (`.pptx`) cùng phần **Speaker Notes** thành video thuyết trình MP4 hoàn chỉnh. Ứng dụng tự động tách slide, chuyển đổi Speaker Notes thành giọng đọc tự nhiên qua **Google Gemini TTS**, cho phép chỉnh sửa trực quan trên Timeline/Inspector và xuất video bằng **FFmpeg**.

### ✨ Tính năng chính
- **Nhập `.pptx` dung lượng lớn:** Hỗ trợ upload theo chunk (lên tới 200MB), tự động trích xuất từng slide và Speaker Notes.
- **Kết xuất slide linh hoạt:** Tự động dùng **LibreOffice + Ghostscript** để render chất lượng cao khi máy có sẵn, hoặc tự động fallback sang engine **SVG + `@resvg/resvg-js`** mà không cần cài thêm phần mềm.
- **Giọng đọc AI (Google Gemini TTS):** Tạo file âm thanh `.wav` cho từng slide hoặc toàn bộ bài thuyết trình, tùy chỉnh giọng đọc, ngôn ngữ, phong cách, tốc độ, khoảng nghỉ và tải về gói `.zip` audio.
- **Trình biên tập trực quan:** Xem trước slide, chỉnh sửa Speaker Notes, cấu hình giọng đọc riêng cho từng slide, quản lý Timeline và danh sách dự án cục bộ.
- **Xuất video MP4 (720p / 1080p / 4K):** Hỗ trợ xuất từng slide hoặc toàn bộ bài thuyết trình với hiệu ứng chuyển cảnh (`none`, `fade`, `slide`, `dissolve`) qua **FFmpeg** và theo dõi tiến trình theo thời gian thực.

### 🛠️ Công nghệ sử dụng
- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, Motion
- **Backend:** Node.js, Express, `tsx`, Multer
- **AI / TTS:** Google Gemini API (`@google/genai`)
- **Xử lý PPTX & Media:** JSZip, `fast-xml-parser`, `@resvg/resvg-js`, FFmpeg *(bắt buộc để xuất MP4)*, LibreOffice + Ghostscript *(tùy chọn)*

### 🚀 Cài đặt & Sử dụng

#### Yêu cầu hệ thống
- **Node.js** (v20+ khuyến nghị) và **npm**
- **FFmpeg** *(bắt buộc để xuất video `.mp4` và điều chỉnh tốc độ giọng đọc)*:
  - Windows: `winget install Gyan.FFmpeg`
  - macOS: `brew install ffmpeg`
  - Linux (Ubuntu/Debian): `sudo apt install ffmpeg`
- **LibreOffice + Ghostscript** *(tùy chọn — để render `.pptx` sát với PowerPoint nhất; nếu không cài, ứng dụng tự dùng SVG fallback)*.

#### 1. Clone dự án & cài đặt thư viện
```bash
git clone https://github.com/minh-kendo25/Silde-to-Video-AI.git
cd Silde-to-Video-AI
npm install
```

#### 2. Cấu hình biến môi trường
Tạo file `.env` từ `.env.example` và điền khóa API Gemini của bạn:
```env
GEMINI_API_KEY="your_real_gemini_api_key"
APP_URL="http://localhost:3000"
```

#### 3. Khởi chạy ứng dụng
```bash
# Chế độ phát triển (Express + Vite HMR tại http://localhost:3000)
npm run dev

# Kiểm tra TypeScript
npm run lint

# Build production
npm run build
```

### 📁 Cấu trúc dự án
```text
Silde-to-Video-AI/
├── server.ts                  # Máy chủ Express + API + Vite dev middleware
├── server/
│   ├── pptxService.ts         # Phân tích .pptx, trích xuất Speaker Notes & render PNG
│   ├── ttsService.ts          # Tạo giọng đọc AI qua Gemini TTS & đóng gói ZIP audio
│   ├── videoService.ts        # Render & ghép video MP4 bằng FFmpeg
│   └── storage.ts             # Quản lý lưu trữ dự án cục bộ trong thư mục data/
├── src/
│   ├── App.tsx                # Giao diện chính của ứng dụng
│   ├── components/            # ImportDropzone, SlideListPanel, PreviewStage,
│   │                          # InspectorPanel, TimelinePanel, TopToolbar, ExportModal
│   ├── services/api.ts        # Giao tiếp REST API với backend
│   └── types/project.ts       # Định nghĩa kiểu dữ liệu Project, Slide, Voice, Video
├── .env.example               # Mẫu cấu hình biến môi trường
├── package.json
└── vite.config.ts
```

---

## 🇬🇧 English

### 📖 Overview
**Slide to Video AI** is a full-stack web application that converts PowerPoint (`.pptx`) decks with **Speaker Notes** into complete narrated MP4 videos. It extracts slides and notes, generates natural AI voiceovers via **Google Gemini TTS**, provides an interactive editor (Preview, Inspector, Timeline), and renders final videos using **FFmpeg**.

### ✨ Key Features
- **Chunked `.pptx` Import:** Upload presentations up to 200MB and automatically extract slides and Speaker Notes.
- **Flexible Slide Rendering:** Uses **LibreOffice + Ghostscript** when available for high-fidelity rendering, with automatic fallback to **SVG + `@resvg/resvg-js`**.
- **AI Voiceover (Google Gemini TTS):** Generate `.wav` narration per slide or in batch with customizable voice, language, style, speed, pauses, and `.zip` audio export.
- **Interactive Studio UI:** Preview slides, edit Speaker Notes, override per-slide voice settings, manage Timeline, and switch between saved local projects.
- **MP4 Video Export (720p / 1080p / 4K):** Export a single slide or the full presentation with transitions (`none`, `fade`, `slide`, `dissolve`) powered by **FFmpeg** with live progress streaming.

### 🛠️ Tech Stack
- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, Motion
- **Backend:** Node.js, Express, `tsx`, Multer
- **AI / TTS:** Google Gemini API (`@google/genai`)
- **PPTX & Media Processing:** JSZip, `fast-xml-parser`, `@resvg/resvg-js`, FFmpeg *(required for MP4 export)*, LibreOffice + Ghostscript *(optional)*

### 🚀 Getting Started

#### Prerequisites
- **Node.js** (v20+ recommended) and **npm**
- **FFmpeg** *(required for MP4 export & audio speed adjustment)*:
  - Windows: `winget install Gyan.FFmpeg`
  - macOS: `brew install ffmpeg`
  - Linux (Ubuntu/Debian): `sudo apt install ffmpeg`
- **LibreOffice + Ghostscript** *(optional — improves `.pptx` rendering fidelity; falls back to SVG rendering if omitted)*.

#### 1. Clone & Install
```bash
git clone https://github.com/minh-kendo25/Silde-to-Video-AI.git
cd Silde-to-Video-AI
npm install
```

#### 2. Configure Environment Variables
Copy `.env.example` to `.env` and add your Gemini API key:
```env
GEMINI_API_KEY="your_real_gemini_api_key"
APP_URL="http://localhost:3000"
```

#### 3. Run the App
```bash
# Development mode (Express + Vite HMR at http://localhost:3000)
npm run dev

# TypeScript type-check
npm run lint

# Production build
npm run build
```

### 📁 Project Structure
```text
Silde-to-Video-AI/
├── server.ts                  # Express server, API routes & Vite middleware
├── server/
│   ├── pptxService.ts         # .pptx parsing, Speaker Notes extraction & PNG rendering
│   ├── ttsService.ts          # Gemini TTS audio generation & ZIP export
│   ├── videoService.ts        # FFmpeg single-slide & full MP4 rendering
│   └── storage.ts             # Local project storage under data/
├── src/
│   ├── App.tsx                # Main studio UI
│   ├── components/            # ImportDropzone, SlideListPanel, PreviewStage,
│   │                          # InspectorPanel, TimelinePanel, TopToolbar, ExportModal
│   ├── services/api.ts        # Backend REST API client
│   └── types/project.ts       # Shared TypeScript types
├── .env.example               # Environment variables template
├── package.json
└── vite.config.ts
```
