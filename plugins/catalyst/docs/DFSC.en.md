# Catalyst for DFSC

## What this is

Catalyst is a cross-platform source-research MCP. This DFSC package contains only the launcher, standard settings, skill and command. The Catalyst runtime is installed separately.

Resource version `0.1.0-preview.1` uses independent provider settings. It does not use the DFSC account broker and does not bundle a WebUI.

## Install

1. Prepare Node.js 24+.
2. Clone and build Catalyst separately:

   ```sh
   git clone https://github.com/7oMB2006/Catalyst.git
   cd Catalyst
   npm ci
   npm run build
   ```

3. Install `catalyst` from the DFSC community marketplace.
4. Set the absolute Catalyst checkout path in the plugin settings.
5. Choose StepFun, Gemini or Custom and enter the model connection.
6. Save and restart the relevant session when DFSC asks.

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

Disable `catalyst__research` or uninstall the plugin in DFSC. The Catalyst runtime, cookies and session files are managed separately.

## Not yet verified

- Native DFSC plugin-center installation and a real MCP handshake on the market candidate.
- Real platforms, real models, billing and long-running behavior.
- DFSC broker quota is not declared by this resource.
- The Catalyst local setup page is not a DFSC plugin WebUI.
