# Catalyst for DFSC

Catalyst 的 DFSC 插件 `0.1.0-preview.5.1` 内含 Catalyst 本体、原 WebUI、研究技能和 `/catalyst`。

右栏工作台需要 DFSC 托管 `webui`、`local-ticket-v1` 和前端 SDK。工作台内的模型路由编辑需要 DFSC #320 的 `catalyst-settings-v1`；旧托管宿主按其设置适配能力提供独立设置或只读页面。正式 DFSC `v1.0.5` 无托管入口，独立设置及模型来源仍在插件中心配置，研究工具在 MCP 中可用。本版保留 preview.4 在旧设置绑定撤销后仍能打开工作台的修复。

市场安装不会克隆仓库、运行 `npm install`、下载 FFmpeg/yt-dlp 或授予模型账户权限。原始源码目录不是可安装发布包。

## 用户获得什么

- 一个跨平台来源研究 MCP：B 站、YouTube、小红书视频/图文和本地视频。
- 11 个默认工具：候选发现、通用视频、长视频、图文、session 管理，以及 3 个 BVR 兼容工具。
- 长视频分段检查点与显式续跑，只处理未完成窗口。
- `catalyst-research` 技能和 `/catalyst` 提示命令。
- DFSC 插件中心内的独立 Provider 配置；Key 由宿主私密保存，不回显。

## 安装与配置

1. 安装 Node.js 24 或更新版本，并确保 `node` 在 DFSC 调用的 PATH 中。
2. 在支持上述接口的隔离宿主中安装暂存包，再从插件详情启动并打开 WebUI；打开页面不需要模型 Key 或源码目录。
3. 在 DFSC 插件配置中为文本、图片、视频、转写分别选择来源：官方账户、独立配置或未分配。
4. 保存更改后，在 DFSC 重启当前会话以应用设置。只在需要媒体采集或转码时准备 yt-dlp、FFmpeg。

MCP 服务标识为 `catalyst__research`。官方账户需要单独授权，各能力不会自动切换来源。需要在 DFSC 和其他 Harness 共用本机 Catalyst 时，可在 DFSC 配置中填写同版已构建的目录；留空使用包内运行时。共用运行时目录不等于共用账户或配置。

## 配置边界

- StepFun：填写官方 API 或 Step Plan 地址、Key、读取模型和 ASR 模型。
- Gemini：填写 Key 和支持所需输入类型的模型。
- Custom：填写 OpenAI 兼容 Base URL、读取模型和 ASR 模型；Key 可选。
- 外部 yt-dlp、Python 和 FFmpeg 路径均为可选项；留空时使用 PATH 上的工具或运行时可用的依赖。发布包不包含这些外部工具。
- 平台 Cookie 文件仅在需要时填写，不绕过付费、私密或其他访问权限。

兼容的 DFSC 宿主通过 Broker 提供官方账户和模型。托管 WebUI 会显示账户模型目录并提供 Agent 交接；独立 Provider、工具路径和平台 Cookie 仍在 DFSC 插件配置中管理，不读取官方账户凭据，也不会修改来源选择或授权。

## 数据、进程与费用

Catalyst 会访问所请求的平台，使用本地文件，并可能启动 Node、FFmpeg、yt-dlp、Python 或本地浏览器。媒体、字幕、笔记正文、OCR、图片和可选评论可能发送给你配置的模型 Provider，并产生费用。

长视频进度默认保存在 `~/.catalyst/sessions`，Cookie 文件由用户显式配置或通过 Catalyst 本地设置页授权保存。插件包本身不包含 `.env`、Key、Cookie、会话、日志或个人绝对路径。

卸载 DFSC 插件会移除包内 Catalyst，不会删除外部 Catalyst 运行时、`~/.catalyst` 数据或用户自行配置的文件。

## 本地设置页

DFSC 从插件的 WebUI 标签页启动并打开原页面。单独运行 `npm run setup` 时，页面仍使用 Catalyst 自己的 `.env`，不读写 DFSC 配置。

## 许可证

Catalyst 代码与文字采用 MIT 许可证，见 `LICENSE`。`server/configuration.mjs` 保留 DFSC 公共配置读取器的来源和 MIT 许可，见 `server/UPSTREAM.md` 与 `server/DFSC-LICENSE`。

`icon.png` 来自 Catalyst Web 设置页顶栏的 `brand-mark` 标识（`web/setup/style.css` 与 `web/setup/index.html`），按插件图标尺寸重新栅格化，不使用第三方图片素材。
