# Catalyst for DFSC

Catalyst 的 DFSC 标准插件资源，版本 `0.1.0-preview.1`。本包提供 MCP 启动声明、研究技能、`/catalyst` 命令和声明式独立配置；**不包含 Catalyst 的本地 Web 设置页**。

Catalyst 本体与依赖需要另行准备。市场安装不会克隆仓库、运行 `npm install`、下载 FFmpeg/yt-dlp 或授予模型账户权限。

## 用户获得什么

- 一个跨平台来源研究 MCP：B 站、YouTube、小红书视频/图文和本地视频。
- 11 个默认工具：候选发现、通用视频、长视频、图文、session 管理，以及 3 个 BVR 兼容工具。
- 长视频分段检查点与显式续跑，只处理未完成窗口。
- `catalyst-research` 技能和 `/catalyst` 提示命令。
- DFSC 插件中心内的独立 Provider 配置；Key 由宿主私密保存，不回显。

## 准备 Catalyst 运行时

1. 安装 Node.js 24 或更新版本，并确保 `node` 在 DFSC 调用的 PATH 中。
2. 单独取得 Catalyst 源码：

   ```sh
   git clone https://github.com/7oMB2006/Catalyst.git
   cd Catalyst
   npm ci
   npm run build
   npm test
   ```

3. 按 Catalyst 文档准备 yt-dlp、FFmpeg，以及所选 Provider 的 Key 和模型。
4. 在 DFSC 插件配置中填写 Catalyst 仓库的**绝对路径**。

插件启动器会检查运行时目录、`dist/index.js` 和必要依赖；不会替你安装或更新它们。

## 安装与配置

1. 在 DFSC「设置 → 插件 → 市场来源」添加社区市场。
2. 在「发现」中安装 `catalyst`。
3. 打开插件配置，填写 Catalyst 运行时目录和独立模型连接。
4. 保存配置，按 DFSC 提示重启需要使用 Catalyst 的会话。
5. 用 `/mcp` 或宿主工具列表确认 `catalyst__research` 已连接。

MCP 服务标识为 `catalyst__research`。保存配置、启用服务和 Full Access 都不是模型付费授权；实际调用仍使用你填写的独立 Provider 账户。

## 配置边界

- StepFun：填写官方 API 或 Step Plan 地址、Key、读取模型和 ASR 模型。
- Gemini：填写 Key 和支持所需输入类型的模型。
- Custom：填写 OpenAI 兼容 Base URL、读取模型和 ASR 模型；Key 可选。
- 外部 yt-dlp、Python 和 FFmpeg 路径均为可选项；留空使用 Catalyst 依赖或 PATH。
- 平台 Cookie 文件仅在需要时填写，不绕过付费、私密或其他访问权限。

当前 DFSC 资源**没有声明 `dfsc.host.json`**，因此不会使用 DFSC 登录账户的 Broker 额度，也不会自动回退到其他 Provider。后续宿主 WebUI 或 Broker 能力接入属于独立版本。

## 数据、进程与费用

Catalyst 会访问所请求的平台，使用本地文件，并可能启动 Node、FFmpeg、yt-dlp、Python 或本地浏览器。媒体、字幕、笔记正文、OCR、图片和可选评论可能发送给你配置的模型 Provider，并产生费用。

长视频进度默认保存在 `~/.catalyst/sessions`，Cookie 文件由用户显式配置或通过 Catalyst 本地设置页授权保存。插件包本身不包含 `.env`、Key、Cookie、会话、日志或个人绝对路径。

卸载 DFSC 插件只移除资源，不删除 Catalyst 本体、`~/.catalyst` 数据或用户私密文件。

## 本地设置页

Catalyst 仓库仍保留 `npm run setup` 本地 Web 设置页，用于 Provider、外部工具和平台登录管理。它是 Catalyst 独立工具，**不是 DFSC 插件 WebUI**，也不会被 DFSC 插件中心加载。

## 许可证

Catalyst 代码与文字采用 MIT 许可证，见 `LICENSE`。`server/configuration.mjs` 保留 DFSC 公共配置读取器的来源和 MIT 许可，见 `server/UPSTREAM.md` 与 `server/DFSC-LICENSE`。

`icon.png` 来自 Catalyst Web 设置页顶栏的 `brand-mark` 标识（`web/setup/style.css` 与 `web/setup/index.html`），按插件图标尺寸重新栅格化，不使用第三方图片素材。
