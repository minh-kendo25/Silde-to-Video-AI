# Slide to Video AI

**Turn PowerPoint slides or PDF pages into a narrated video.**

Combine slides, AI narration and demo clips in one editor, then export an MP4 for a project report, lesson or product walkthrough.

[**Download for Windows**](https://github.com/minh-kendo25/Silde-to-Video-AI/releases/latest) · [Tiếng Việt](../README.md) · [Detailed guide (Vietnamese)](guide-vi.md)

Windows 10/11 x64. The installer includes the runtime and FFmpeg; Node.js is not required.

![Slide to Video AI 1.4.0 demonstrating how to get a Gemini API key](images/guide-1.4-en.png)

Version 1.4.0 opens with an eight-step animated walkthrough. Select **Guide** to replay any step. Steps 4 and 5 show how to get, save and test a Gemini API key.

## Make your first video

1. **Import a PowerPoint or PDF.** Download the Windows `.exe` from the latest release's **Assets**, install it and open the app. Choose **English** at the top, then select **Import**. PowerPoint Speaker Notes become the narration script.
2. **Generate narration.** Under **Narration**, review the imported Speaker Notes or type a script for each slide. Select **Connect Gemini** to add your own key, then **Generate narration for this slide**. [Get a Gemini API key](https://aistudio.google.com/apikey)
3. **Preview and export.** Choose **Preview** to check the video, then **Export MP4**. To add a demo clip, open **Advanced editing → Media → Add video**.

AI narration needs an internet connection and your own Gemini API key. Model access, quotas and any charges depend on your Google account and project. Without a key, you can still edit slides and export video using existing audio.

## Cut clips on the timeline

Open **Advanced editing**, drag the blue playhead to the cut point, right-click a narration or video clip and choose **Split at playhead**. You can also select a clip and use **Split clip** on the timeline toolbar. Right-click a clip to trim either side of the playhead, delete a section or restore the source clip. Right-click a slide to shorten or delete it.

![The narration clip context menu on the timeline in version 1.3.0](images/editor-1.3-timeline.jpg)

## What you can do

- Edit narration per slide and choose voice, speed, style and pauses.
- Move narration independently of slide durations.
- Play demo clips after a slide or use them in place of a slide image.
- Edit textboxes extracted from PPTX. Import each PDF page as a slide image.
- Use **Media → Use PowerPoint animation** to render the original slide's animations as a clip on Windows with PowerPoint installed.
- Export a full presentation or a single slide as MP4 at 720p, 1080p or 4K; download narration as WAV or a ZIP of audio files.
- Save projects locally and reopen them later.
- From Windows version 1.4.0, select the version number below the app name, then **Check for updates → Download update**. After the installer is verified, choose **Close and install update**.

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
