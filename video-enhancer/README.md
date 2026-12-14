# HeavenzFire Video Enhancer

Two separate, local-first workflows for video you own or are authorized to edit:

1. **Live browser enhancement** — a user-invoked Chrome Manifest V3 extension that applies reversible CSS color filters to a video element in the active tab.
2. **Rendered export** — a Node.js CLI that invokes FFmpeg with a selected enhancement filter graph and writes a new file. The source is never overwritten.

## Live Chrome mode

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Select **Load unpacked** and choose `video-enhancer/extension` from this repository.
4. Open a page containing the video and click the extension icon.
5. Adjust brightness, contrast, saturation, and hue. Use **Find playing video** if the page has multiple video elements.
6. Click the extension icon again to remove the panel and restore the original inline filter.

The extension requests only `activeTab` and `scripting`. It does not request broad site access, read page text, capture credentials, download media, or transmit video data. It only runs after the user clicks the extension action. Browser support and site restrictions may prevent injection on protected browser pages.

The live path uses CSS filters. It does not claim to perform AI restoration, denoising, super-resolution, or true spatial sharpening.

## Rendered export mode

Requirements: Node.js 20+ and FFmpeg available on PATH (or set `FFMPEG_PATH`).

PowerShell example:

```powershell
cd video-enhancer
node .\export.mjs "C:\Videos\source.mp4" "C:\Videos\enhanced.mp4" --preset vivid
```

Presets: `natural`, `vivid`, `cinematic`, `monochrome`.

The export pipeline:
- invokes FFmpeg with an argument array and `shell: false`;
- refuses to use the same resolved path for input and output;
- uses `-n` so an existing output is not overwritten;
- preserves the first video stream and optional audio stream;
- applies FFmpeg `eq` and `unsharp` filters;
- encodes H.264 video and AAC audio in an MP4-compatible output.

The export requires a local source file. This repository integration does not fetch the Facebook Reel or bypass platform download controls. If the Reel is yours, use Facebook's permitted download/export route or provide a locally available copy you are authorized to edit.

## Tests

```powershell
cd video-enhancer
npm test
```

The unit tests validate preset construction, argument safety, path separation, and overwrite protection. They do not substitute for a real-media FFmpeg integration test or a Chrome browser smoke test.

## Current verification boundary

GitHub CI runs the Node unit tests. Live rendering still needs a manual Chrome test against a permitted video page, and export quality needs a sample-video review on the target machine with FFmpeg installed.