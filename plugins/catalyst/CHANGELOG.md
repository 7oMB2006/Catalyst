# Changelog

## 0.1.0-preview.5.1

- 首次配置托管工作台时，国内 Step Plan 若已共享 `stepaudio-3-asr`，语音转写会预选该模型。保存前可更改或选择不使用。已有选择和独立服务不变，不继承 BVR 授权。

## 0.1.0-preview.5

- 在 Catalyst 托管设置页编辑独立模型连接、工具路径、Cookie 文件路径和各能力的 Broker 来源。Key 只写；会话重启后使用保存的来源。
- 区分研究记录使用的模型选择版本和本次 MCP 启动绑定的 Broker 执行租约。租约变更时拒绝执行，不改用其他来源。
- 保留 preview.4 的启动修复：以前的设置绑定已撤销时，仍可用当前安装收据启动；没有适用的保存协议时使用只读设置。
- 工作台内的设置与 Broker 路由联动需要 DFSC #320 的能力；无托管工作台的正式 DFSC `v1.0.5` 继续从插件中心管理独立设置与模型来源。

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
