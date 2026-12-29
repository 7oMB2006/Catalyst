# Catalyst for DFSC

Catalyst 的 DFSC 插件候选版 `0.1.0-preview.6`。暂存包内含 Catalyst 本体、原 WebUI、研究技能和 `/catalyst`。

右栏原 WebUI 需要 DFSC 1.0.x 支持托管 `webui`、`local-ticket-v1` 和 frontend host SDK；仅支持离线 `frontends` 的宿主不满足该要求。`0.1.0-preview.6` 将模型来源改为全局互斥：DFSC Broker（默认推荐）或 Catalyst 原生配置，并修复 DFSC 托管 WebUI 一键登录无法打开浏览器窗口的问题。`0.1.0-preview.4` 修复了旧 binding 导致 WebUI 无法启动的问题。

市场安装不会克隆仓库、运行 `npm install`、下载 FFmpeg/yt-dlp 或授予模型账户权限。原始源码目录不是可安装发布包。

## 用户获得什么

- 一个跨平台来源研究 MCP：B 站、YouTube、小红书视频/图文和本地视频。
- 11 个默认工具：候选发现、通用视频、长视频、图文、session 管理，以及 3 个 BVR 兼容工具。
- 长视频分段检查点与显式续跑，只处理未完成窗口。
- `catalyst-research` 技能和 `/catalyst` 提示命令。
- DFSC 插件中心内的 Catalyst 原生 Provider 配置；Key 由宿主私密保存，不回显。

## 安装与配置

1. 安装 Node.js 24 或更新版本，并确保 `node` 在 DFSC 调用的 PATH 中。
2. 在支持上述接口的隔离宿主中安装暂存包，再从插件详情启动并打开 WebUI；打开页面不需要模型 Key 或源码目录。
3. 在 DFSC 插件配置中选择一种模型来源：**DFSC Broker（默认推荐）**或 **Catalyst 原生配置**。两者全局互斥，不再按文本、图片、视频、转写分别混合。
4. 保存更改后，在 DFSC 重启当前会话以应用设置。只在需要媒体采集或转码时准备 yt-dlp、FFmpeg。

MCP 服务标识为 `catalyst__research`。Broker 使用 DFSC 官方账户，需要单独授权；原生配置使用 Catalyst 直连 Provider。两者不会自动回退。需要在 DFSC 和其他 Harness 共用本机 Catalyst 时，可在 DFSC 配置中填写同版已构建的目录；留空使用包内运行时。共用运行时目录不等于共用账户或配置。

## 配置边界

- DFSC Broker 与 Catalyst 原生配置全局互斥。选择 Broker 时，下面的 Provider、Key 和模型设置不参与调用。
- StepFun：填写官方 API 或 Step Plan 地址、Key、读取模型和 ASR 模型。这里使用 Catalyst 直连账户，不使用 DFSC Broker 额度。
- Gemini：填写 Key 和支持所需输入类型的模型。
- Custom：填写 OpenAI 兼容 Base URL、读取模型和 ASR 模型；Key 可选。
- 外部 yt-dlp、Python 和 FFmpeg 路径均为可选项；留空时使用 PATH 上的工具或运行时可用的依赖。发布包不包含这些外部工具。
- 平台 Cookie 文件仅在需要时填写，不绕过付费、私密或其他访问权限。

本地联调包需使用带 Model Services 扩展的 DFSC 1.0.5 预览构建，不能仅按版本号判断。宿主与插件均需更新，尚未发布。
文本、图片、视频和语音识别属于同一核心组；切到 Broker 后仍保留原生工具路径和平台设置。没有决策模型也能运行。
托管 WebUI 仅在主动请求时读取账户模型目录。选择来源后需请求宿主确认；保存不授予调用权限，重启会话后才应用。
另一个入口更改来源时，未保存的草稿不会被覆盖；请核对后重新读取。旧混合选择需重新确认。
插件前端、Agent/MCP 和后台授权相互独立；撤销不会退回已发生的费用。插件不读取官方账户凭据。

## 数据、进程与费用

Catalyst 会访问所请求的平台，使用本地文件，并可能启动 Node、FFmpeg、yt-dlp、Python 或本地浏览器。媒体、字幕、笔记正文、OCR、图片和可选评论可能发送给你配置的模型 Provider，并产生费用。

长视频进度默认保存在 `~/.catalyst/sessions`，Cookie 文件由用户显式配置或通过 Catalyst 本地设置页授权保存。插件包本身不包含 `.env`、Key、Cookie、会话、日志或个人绝对路径。

卸载 DFSC 插件会移除包内 Catalyst，不会删除外部 Catalyst 运行时、`~/.catalyst` 数据或用户自行配置的文件。

## 本地设置页

DFSC 从插件的 WebUI 标签页启动并打开原页面。页面默认展示 Broker 模式预览，可切换查看 Catalyst 原生配置；实际调用来源仍在 DFSC 插件配置中管理。单独运行 `npm run setup` 时，页面仍使用 Catalyst 自己的 `.env`，不读写 DFSC 配置。

## 许可证

Catalyst 代码与文字采用 MIT 许可证，见 `LICENSE`。`server/configuration.mjs` 保留 DFSC 公共配置读取器的来源和 MIT 许可，见 `server/UPSTREAM.md` 与 `server/DFSC-LICENSE`。

`icon.png` 来自 Catalyst Web 设置页顶栏的 `brand-mark` 标识（`web/setup/style.css` 与 `web/setup/index.html`），按插件图标尺寸重新栅格化，不使用第三方图片素材。
