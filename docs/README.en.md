# Slide to Video AI

**Turn PowerPoint slides and Speaker Notes into a narrated video.**

Combine slides, AI narration and demo clips in one editor, then export an MP4 for a project report, lesson or product walkthrough.

[**Download for Windows**](https://github.com/minh-kendo25/Silde-to-Video-AI/releases/download/v1.0.0/Slide-to-Video-AI-Setup-1.0.0-x64.exe) · [Tiếng Việt](../README.md) · [Detailed guide (Vietnamese)](guide-vi.md)

Windows 10/11 x64. The installer includes the runtime and FFmpeg; Node.js is not required.

![Editor with slides, Speaker Notes and independent timeline tracks](images/editor.png)

## Make your first video

1. **Import a PPTX.** Install and open the Windows app, then select **Nhập PPTX**. Start with 2–3 slides. Speaker Notes become the narration script; you can edit them inside the app.
2. **Generate narration.** Open **API key** and add your own [Gemini API key](https://aistudio.google.com/apikey). In **Voice**, review the script, choose a voice and select **Tạo Audio**. The interface currently uses Vietnamese labels.
3. **Preview and export.** Optionally add a demo clip via **Media → Thêm video**, adjust the timeline, select **Phát thử** to preview, then **Xuất video** to export. Try 720p for the first export.

AI narration needs an internet connection and your own Gemini API key. Model access, quotas and any charges depend on your Google account and project. Without a key, you can still edit slides and export video using existing audio.

## What you can do

- Edit narration per slide and choose voice, speed, style and pauses.
- Move and trim audio independently of slide durations.
- Append demo clips after a slide's presentation segment.
- Edit textboxes extracted from PPTX, replace slide images or import images from a PDF.
- Export a full presentation or a single slide as MP4 at 720p, 1080p or 4K; download narration as WAV or a ZIP of audio files.
- Save projects locally and reopen them later.

Microsoft PowerPoint and the presentation's fonts are recommended for faithful rendering on Windows. Other platforms use fallback renderers. Layout, fonts and original PowerPoint animations may differ; preview before exporting the full presentation. The editor provides its own motion presets.

## Run from source

Requires Node.js 22.12+.

```bash
git clone https://github.com/minh-kendo25/Silde-to-Video-AI.git slide-to-video-ai
cd slide-to-video-ai
npm ci
npm run dev
```

Open **http://localhost:3000**. On Windows, you can also run `START-WINDOWS.cmd` after downloading the source; it installs dependencies on first launch. Keep the terminal open while using the source version. Add your API key through the interface; no `.env` is required to get started.

## Local data and AI processing

The desktop app stores projects and API key settings in `%APPDATA%/slide-to-video-ai/data`. The source version uses its local `data/` directory. Back up your data before moving or updating the app, and keep credentials private.

Narration text is sent to Gemini when generating AI audio. Local project storage does not mean AI generation runs offline. The Windows installer is currently unsigned, so Windows may display an unknown-publisher warning.

## Feedback and contributions

[Report a bug](https://github.com/minh-kendo25/Silde-to-Video-AI/issues/new?template=bug_report.yml) or [suggest a feature](https://github.com/minh-kendo25/Silde-to-Video-AI/issues/new?template=feature_request.yml). Vietnamese and English reports are welcome. Use a sanitized sample if you attach a presentation; never attach API keys or your settings directory.

For development commands and the source layout, see the [developer guide](guide-vi.md#dành-cho-lập-trình-viên).

If the app helps you, a GitHub star or a link shared with someone making presentation videos helps others find it.
