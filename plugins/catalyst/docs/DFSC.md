# Catalyst for DFSC

## 这是什么

Catalyst 是跨平台来源研究 MCP。DFSC 插件包只提供启动器、标准配置、技能和命令；Catalyst 本体需要单独安装。

当前资源版本为 `0.1.0-preview.1`，使用独立 Provider 配置，不使用 DFSC 账户 Broker，也不包含 WebUI 前端。

## 安装

1. 准备 Node.js 24+。
2. 单独克隆并构建 Catalyst：

   ```sh
   git clone https://github.com/7oMB2006/Catalyst.git
   cd Catalyst
   npm ci
   npm run build
   ```

3. 在 DFSC 社区市场安装 `catalyst`。
4. 在插件配置中填写 Catalyst checkout 的绝对路径。
5. 选择 StepFun、Gemini 或 Custom，并填写对应模型连接。
6. 保存后按提示重启会话。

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

在 DFSC 插件中心关闭 `catalyst__research` 服务或卸载插件即可停止 DFSC 侧加载。Catalyst 本体、用户 Cookie 和 session 文件需要按 Catalyst 文档单独管理。

## 已知未验证范围

- DFSC 原生插件中心安装与真实 MCP 握手需在市场候选包上单独验收。
- 真实平台、真实模型、账户计费和长时间运行需分别验证。
- 当前资源未声明 DFSC Broker 能力，不能使用 DFSC 登录账户额度。
- Catalyst 本地设置页不是 DFSC 插件 WebUI。
