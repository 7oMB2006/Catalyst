# Catalyst for DFSC

## What this is

Catalyst is a cross-platform source-research MCP. `0.1.0-preview.5.1` bundles Catalyst and its original [WebUI](WEBUI.md). Full managed settings and route editing in the workbench require the capabilities in DFSC PR #320. Published DFSC `v1.0.5` has no managed WebUI; use the plugin center to configure independent MCP settings and model sources.

The previous `0.1.0-preview.1` required a separate Catalyst checkout and did not declare Broker or WebUI support.

## Install

1. Prepare Node.js 24+.
2. Install the staged package. On hosts with managed WebUI, start it from the plugin's WebUI tab; no source checkout or model key is required to open it.
3. In a compatible DFSC host, use the Catalyst WebUI to assign text, image, video and transcription sources and to edit independent providers, tool paths and Cookie file paths. Use the DFSC Broker with explicit authorization, choose an independent source, or leave a capability unassigned.
4. Restart the current DFSC session after saving changes to apply them. Configure FFmpeg and yt-dlp for media workflows that require them. An optional compatible runtime override is available in the independent settings.

The MCP service is `catalyst__research`. If it is absent, check Node.js, the runtime path, dependencies and the required session restart.

## Available tools

- `discover_bilibili_videos`: bounded Bilibili candidate search; candidates are not read evidence.
- `analyze_video_url`: read one public video or an explicit time window.
- `analyze_long_video_url`: segmented overview and detail reading for a full video or Bilibili part.
- `resume_long_video_research`: retry only unfinished windows for the same question.
- `get_research_session`, `list_research_sessions`, `delete_research_session`: manage local long-video records.
- `analyze_xiaohongshu_note`: read note text, per-page OCR or image observations; confirmed videos route to the video engine.
- `analyze_bilibili_video`, `analyze_video`, `inspect_video_window`: retained BVR compatibility tools.

Example:

```text
/catalyst https://www.bilibili.com/video/BV1DTxXzUEvW/?p=17 Explain the attention mechanisms in this part. Separate quotations, visual evidence and inference.
```

## Evidence and limits

- `language` prefers captions and falls back to audio/ASR.
- `vision` reads silent frames only.
- `multimodal` uses audio and frames; long-video reading keeps ASR language evidence explicit.
- Model findings remain `unverified`. A valid evidence id proves reference structure, not factual correctness.
- Program-recorded windows, pages and states define coverage; they do not prove frame-by-frame or word-by-word accuracy.
- Search candidates, captions, ASR, OCR and model interpretations can all be wrong.

## Data and cost

Catalyst accesses platforms, downloads temporary media and starts local tools. Media, captions, note text, OCR, images and optional comments may be sent to the configured model provider and may incur charges.

Long-video records default to `~/.catalyst/sessions`. They contain redacted results and progress, not media, keys or signed access URLs. Uninstalling the DFSC plugin does not delete this data.

## Disable or uninstall

Disable `catalyst__research` or uninstall the plugin in DFSC. Uninstall removes the bundled runtime; external runtimes and user-managed cookies and session files are separate.

## Not yet verified

- Real platforms, real models, billing and long-running behavior.
- The standalone `npm run setup` page uses Catalyst's own `.env`, not DFSC settings.
