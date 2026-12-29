# Changelog

## 0.1.0-preview.6

- 修复 DFSC 托管 WebUI 一键登录找不到 Chrome/Edge，或浏览器启动后立即退出的问题。
- Windows 登录窗口显式解析浏览器路径，并仅向浏览器进程补齐真实用户目录环境变量；仍使用独立临时会话，不读取日常浏览器登录态。
- 保留 `preview.5.1` 的首次配置 ASR 预选：国内 Step Plan、未配置任何来源且宿主提供该模型时，语音识别预选 `stepaudio-3-asr`。
- 版本递增到 `0.1.0-preview.6`，避免与社区 Market 已有的 `preview.5` 冲突。

## 0.1.0-preview.5.1

- 首次配置托管工作台时，国内 Step Plan 若已共享 `stepaudio-3-asr`，语音转写会预选该模型。保存前可更改或选择不使用；已有选择和独立服务不变，不继承 BVR 授权。

## 0.1.0-preview.5

- DFSC 模型来源改为全局互斥：DFSC Broker（默认推荐）或 Catalyst 原生配置，不再按能力混合。
- 移除 `independentCapabilities` 与 `independentTools` 声明，宿主使用单来源模式。
- Catalyst 设置区更名为「Catalyst 原生配置」，明确直连 Key 和模型不使用 DFSC Broker 额度。
- WebUI 新增模型模式卡片与 Broker/原生配置预览，默认展示 Broker；实际调用来源仍由 DFSC 插件配置管理。
- 模式卡片使用 DFSC 与 Catalyst 正式图标，并以不同配色和微交互区分两种来源。
- WebUI 同步更新标题与说明，保留官方账户模型目录和 Agent 交接能力。

## 0.1.0-preview.4

- 修复 DFSC 更新后旧 binding 仍处于撤销状态时，Catalyst WebUI 无法启动的问题。
- WebUI 启动身份改用 `ConfigurationReader.installation()` 校验当前安装 receipt，不再要求旧设置 binding 有效。
- 设置 binding 不可用时降级为只读未配置页面，账户模型与 Agent 面板仍可使用。
- 统一 Catalyst、MCP 与插件运行时版本为 `0.1.0-preview.4`。

## 0.1.0-preview.3

- 递增 DFSC 插件包版本，让已安装旧版 `0.1.0-preview.2` 的客户端能发现托管 WebUI 兼容性修复。内置 Catalyst runtime 不变。

## 0.1.0-preview.2

- 插件包内置 Catalyst runtime、原 WebUI 和锁定版本的 Playwright Core；市场安装不再要求源码 checkout。
- 新增 DFSC Broker 与独立 Provider 的按能力混合路由；未分配或不可用的能力明确失败，不自动回退。
- 新增 `local-ticket-v1` 托管 WebUI、独立设置同步和平台登录 Cookie 管理。
- 适配 DFSC 1.0.5 frontend host SDK，移除废弃的 `settingsFields`；托管页面可读取账户模型并交给 Agent 检查，独立设置在插件配置中管理。
- 会话与任务记录改写到 DFSC managed profile，插件包不包含 `.env`、Key、Cookie 或会话。
- 改进 FFmpeg/yt-dlp 检测、启动环境隔离和 Custom 混合路由校验。
- 增加可复现的 WebUI 构建与市场暂存脚本；要求 DFSC 1.0.x 的托管 WebUI 与 frontend host SDK。

## 0.1.0-preview.1

- 新增 DFSC 标准插件资源：MCP 启动器、独立配置、技能与 `/catalyst` 命令。
- 使用外置 Catalyst runtime；市场安装不执行 npm、pip 或依赖下载。
- 声明 Node.js 24+、Catalyst 运行时、媒体工具、模型额度和可选平台 Cookie。
- 不包含 WebUI 前端，不声明 DFSC Broker 宿主能力。
- 保留 Catalyst、DFSC 配置读取器和第三方依赖的许可证与来源说明。
