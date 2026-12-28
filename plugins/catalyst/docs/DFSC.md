# Catalyst for DFSC

## 这是什么

Catalyst 是跨平台来源研究 MCP。`0.1.0-preview.5.1` 带 Catalyst 本体和[原 WebUI](WEBUI.md)。工作台内的完整托管设置与路由编辑需要 DFSC #320 的能力。正式 DFSC `v1.0.5` 无托管入口，继续在插件中心配置独立 MCP 和模型来源。

旧版 `0.1.0-preview.1` 需要外部 Catalyst，并且不声明 Broker 和 WebUI。

## 安装

1. 准备 Node.js 24+。
2. 安装 `catalyst` 发布包。支持托管工作台的宿主可在 WebUI 页启动服务后点「打开 WebUI」，不需要先保存配置；没有入口时跳过此步。
3. 在支持 Catalyst 设置协议的 DFSC 中，直接在 Catalyst 工作台分配文本、图片、视频和转写来源，并编辑独立 Provider、工具路径和 Cookie 文件设置。独立来源可使用 StepFun、Gemini 或 OpenAI 兼容服务。官方来源由 DFSC Broker 确认账户与模型，需要单独授权。
4. 保存更改后，在 DFSC 重启当前会话以应用设置。需用外部工具时配置 yt-dlp 和 FFmpeg；需要复用已有 Catalyst 时，可在独立配置中指定同版运行时。

服务标识为 `catalyst__research`。如果宿主没有加载它，先检查 Node.js、运行时路径、依赖和保存后的会话重启状态。

## 可以使用什么

- `discover_bilibili_videos`：有界 B 站候选搜索，不把搜索结果当作已读证据。
- `analyze_video_url`：读取一个公开视频或明确时间窗。
- `analyze_long_video_url`：完整视频或 B 站分 P 的分段概览与精读。
- `resume_long_video_research`：只补读同一问题的未完成窗口。
- `get_research_session`、`list_research_sessions`、`delete_research_session`：管理本地长视频记录。
- `analyze_xiaohongshu_note`：读取笔记正文、逐页 OCR 或图片画面；确认视频后路由到视频引擎。
- `analyze_bilibili_video`、`analyze_video`、`inspect_video_window`：保留的 BVR 兼容工具。

示例：

```text
/catalyst https://www.bilibili.com/video/BV1DTxXzUEvW/?p=17 这一节介绍了哪些自注意力机制？请区分原话、画面证据和推断。
```

## 证据与限制

- `language` 优先使用字幕，否则使用音频/ASR。
- `vision` 只看静音画面。
- `multimodal` 同时使用声音和画面；长视频会显式保留 ASR 语言证据。
- 模型 Findings 始终是 `unverified`；有效 evidence_id 只证明引用结构成立。
- 覆盖范围以程序记录的时间窗、图片页和状态为准，不等于逐帧或逐字准确。
- 搜索候选、字幕、ASR、OCR 和模型解释都可能出错，需要回到原始来源核查。

## 数据与费用

Catalyst 会访问平台、下载临时媒体并启动本地工具。媒体、字幕、正文、OCR、图片和可选评论可能发送给配置的模型 Provider，并消耗账户额度。

长视频记录默认写入 `~/.catalyst/sessions`，只保存脱敏结果和进度，不保存媒体、Key 或签名获取地址。卸载插件不会删除这些数据。

## 停用与卸载

在 DFSC 插件中心关闭 `catalyst__research` 服务或卸载插件即可停止 DFSC 侧加载。卸载会移除包内本体；外部运行时和用户另存的 Cookie、进度记录不随插件删除。

## 已知未验证范围

- 真实平台、真实模型、账户计费和长时间运行需分别验证。
- `npm run setup` 的独立设置页仍使用 Catalyst 自己的 `.env`。
