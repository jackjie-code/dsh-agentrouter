# dsh-agentrouter

为 **DeepSeek Harness (DSH)** 打造的 **AgentRouter** 模型接入插件，内置**左侧栏独立入口**（`sidebar.panellist` + `main`）和**设置页快捷入口**（`settings.section`）。

无需构建步骤，零外部运行时依赖，直接兼容 DSH Desktop / Web（`>= 0.2.x`）。

## 功能特性

- **左侧栏管理面板**：点击 DSH 左侧栏的 **AgentRouter** 图标即可打开完整管理台（同时也可在「设置 → AgentRouter」进入）。
- **多节点与双协议支持**（对齐 [WorkBuddy 接入文档](https://agentrouter.org/docs/workbuddy.html)）：
  - **官方文档主站（默认）**：`https://agentrouter.org/v1`（OpenAI）/ `https://agentrouter.org`（Anthropic，不加 `/v1`）
  - **其他网关节点**：`https://co.agentrouter.org`
  - **自定义地址**：支持任意 OpenAI / Anthropic 兼容网关（自动避免重复 `/v1/v1`）
  - 协议切换：`OpenAI Chat Completions (/v1/chat/completions)`（默认，兼容全部官方模型）与 `Anthropic Messages (/v1/messages)`；当全局选 Anthropic 时调用 `gpt-5.6-sol` / `gpt-6-astra` 会自动路由到 OpenAI 端点
- **官方当前模型目录**：
  - OpenAI：`gpt-5.6-sol`、`gpt-6-astra`（仅 OpenAI 端点）
  - Anthropic：`claude-opus-5`、`claude-opus-4-8`（OpenAI & Anthropic）
  - 智谱：`glm-5.3`（OpenAI & Anthropic）
  - DeepSeek：`deepseek-v4-flash`（OpenAI & Anthropic）
  - 令牌获取：https://ps.air-outer.com/console/token · 可用模型：https://ps.air-outer.com/console/personal · 定价页：https://ps.air-outer.com/pricing
- **完整的 `llm` Adapter 能力**：
  - 注册 Provider ID：`agentrouter`（显示名：`AgentRouter`）
  - 支持流式文本、思考/推理（`reasoning_content` / Anthropic `thinking`）、工具调用（`tool-call` / `tool-result`，兼容 `dsh-llm` 0.1.x 与 0.1.7+）、图片附件输入
  - 实现 `prepareCall`（兼容 DSH `>= 0.1.1-rc.2`）
  - 支持静默重试（429 / 5xx / 网络抖动、`Retry-After`）、请求超时与 `AbortSignal` 取消
- **模型目录管理**：一键同步远程 `/v1/models`、搜索筛选、启用/停用、设为默认、编辑上下文窗口/最大输出/视觉/推理能力、自定义模型增删、恢复默认。
- **请求头预设与 WAF 兼容**：内置标准 / Claude Code 兼容头 / Codex CLI 兼容头 presets，支持可视化添加自定义请求头（防 CRLF 注入）。
- **安全设计**：
  - API Key 仅保存在本机 `~/.dsh/dsh-agentrouter/config.json`（文件权限 `0600`），原子写入。
  - 支持通过环境变量 `AGENTROUTER_API_KEY`（可自定义名称）读取密钥，无需落盘。
  - 管理接口 `/plugins/agentrouter/*` 仅允许本机回环及同源 / `dsh-app://` 来源访问，**永不向前端回显明文 Key**。
  - 脱敏调用日志仅记录时间、模型、协议、状态、延迟、Token 数与错误摘要，不记录密钥和对话内容。

## 安装

### 方式一：安装 `.tgz` 压缩包（最适合直接发给朋友）

先拿到 `dsh-agentrouter-0.1.0.tgz`，然后根据系统执行：

**macOS（Desktop 桌面版）：**

```bash
"/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh" plugin --profile desktop add /你的路径/dsh-agentrouter-0.1.0.tgz
```

**Windows（Desktop 桌面版，PowerShell）：**

在安装目录找到 `resources\runtime\cli\bin\dsh`（或已加入 PATH 的 `dsh`），执行：

```powershell
dsh plugin --profile desktop add "C:\你的路径\dsh-agentrouter-0.1.0.tgz"
```

**Web profile 或全局已安装 `dsh` CLI：**

```bash
dsh plugin --profile web add /你的路径/dsh-agentrouter-0.1.0.tgz
```

### 方式二：从 GitHub 仓库或本地源码目录安装

```bash
# 从本地源码目录安装
dsh plugin --profile desktop add /你的路径/dsh-agentrouter

# 或推送到 GitHub 后安装
dsh plugin --profile desktop add github:<用户名>/<仓库名>
```

安装完成后重启 DeepSeek Harness，在**左侧栏**点击 **AgentRouter** 即可进入配置面板。

> **分享提示**：插件包只包含 `lib/`、`cordis.patch.yml`、`icon.svg`、`package.json` 和 `README.md`，**不包含**任何本机 API Key 或个人配置。每个使用者安装后各自填写自己的 API Key（配置仅保存在各自的 `~/.dsh/dsh-agentrouter/config.json`）。

### 方式二：通过 `cordis.patch.yml` 覆盖（可选）

```yaml
- id: dsh-agentrouter
  name: dsh-agentrouter
  config:
    enabled: true
    endpoint: intl        # intl | cn | custom
    protocol: anthropic-messages  # anthropic-messages | openai-chat
    apiKeyEnv: AGENTROUTER_API_KEY
    silentRetry: true
```

## 目录结构

```text
dsh-agentrouter/
├── package.json              # DSH bundle 清单
├── cordis.patch.yml          # Cordis 加载补丁
├── icon.svg                  # 插件图标
├── lib/
│   ├── index.js              # 宿主入口（注册 llm adapter 与 HTTP 路由）
│   ├── config.js             # 配置持久化（0600、原子写、Key 掩码、URL 规范化）
│   ├── models.js             # 模型目录规范化、去重、合并、默认清单
│   ├── protocol-openai.js    # OpenAI Chat Completions 序列化与 SSE 解析
│   ├── protocol-anthropic.js # Anthropic Messages 序列化与 SSE 解析
│   ├── adapter.js            # AgentRouter LlmAdapter、连通性测试、模型拉取、指标
│   ├── http.js               # /plugins/agentrouter/* 管理 API 与安全校验
│   └── client.js             # 浏览器客户端（左侧栏入口 + 主面板 + 设置页入口）
└── test/                     # node:test 单元测试
```

## 开发与验证

```bash
npm run check
npm test
```

## 排查提示

- 若提示 **`401 unauthorized_client_error`（`unauthorized client detected`）**：AgentRouter 主站在服务端限制了允许直连的客户端列表，目前会直接拒绝 DeepSeek Harness 与通用 OpenAI SDK 的直连请求。请通过其支持渠道（`https://discord.gg/HgekCyHJqB`）反馈申请支持，或改用你自己的兼容网关地址。
- 若提示 **`503 无可用渠道`**：模型名必须与 https://ps.air-outer.com/console/personal 及 https://ps.air-outer.com/pricing 完全一致（含连字符）。
- 若之前在 `cordis.patch.yml` 里配置过旧的 `dsh-llm-agentrouter`（未安装），本插件使用独立 ID `dsh-agentrouter` 与 Provider ID `agentrouter`，互不冲突；也可以按需清理旧配置段。
- 若左侧栏未显示图标：确认 DSH 版本支持 `sidebar.panellist` 槽位；同时仍可通过「设置 → AgentRouter」访问完全相同的管理界面。
