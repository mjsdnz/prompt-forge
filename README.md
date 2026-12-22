# Prompt Forge · 渐进式提示词引导精化工具

一个专注于**生成与精化提示词**（而不是直接生成成品）的本地工具。  
你只需写下一个笼统或初步的想法，AI 会自动拆解关键维度，通过**一步一步的卡片选择**引导你澄清意图，最终合成可直接复制给任意 AI 使用的专业提示词。

## 核心特点

- **统一 CLI 接口驱动**：所有 AI 调用（无论是远程官方 API、第三方中转，还是本地 `claude` / `gemini` / `ollama` 等 CLI 命令）全部通过统一的 `bin/ai-cli.js` 接口调度。
- **内置常用预置 + 完全自定义**：
  - 预置 API：DeepSeek、OpenAI、Google Gemini 官方 API、通义千问 (DashScope)、智谱 GLM、硅基流动 (SiliconFlow)、Ollama 本地 API。
  - 预置本地 CLI：`agy`（Google Antigravity CLI）、`codex`、`claude`、`gemini`、`ollama`。
  - **Windows 应用目录自动探测**：即使 `codex`、`agy` 等命令未加入系统 `PATH`，也会自动扫描常见包管理器目录（npm/pnpm/bun/cargo/scoop/WinGet）、Windows 应用安装目录（`Programs` / `Program Files`）、IDE 扩展内置目录（VS Code / Cursor / Antigravity）、注册表 `App Paths` 与 MSIX 应用包并直接启动。
  - 支持在网页或命令行随时新增、修改、测试自定义 API 或自定义本地 CLI 命令。
- **动态多轮引导**：
  - 先规划 4~5 个贴合当前任务的精化维度，再根据你每一步的选择动态生成下一步选项。
  - 支持单选/多选卡片、自定义补充、跳过、回退修改、提前生成、继续深挖一步。
- **提示词工作台**：
  - 支持切换 **结构化完整版 / 精简版 / System 模板** 与 **中文 / 英文提示词**。
  - 支持一键微调、复制、导出 Markdown、本地历史记录。

## 快速开始

### 方式 1：一键快速启动（推荐）
- **Windows**：直接双击项目根目录的 `start.bat`，会自动启动本地服务并打开默认浏览器（如 3456 端口被占用会自动顺延端口）。
- **Windows 终端交互模式**：双击 `guide.bat`。
- **macOS / Linux**：运行 `./start.sh`。

### 方式 2：命令行启动
```bash
# 1. 安装依赖
npm install

# 2. 启动 Web 界面（默认 http://127.0.0.1:3456）
npm start
# 或启动并自动打开浏览器
npm run start:open
```

## 打包免 Node.js 独立版

```bash
# 默认打包独立版（内置 runtime/node.exe，不依赖目标电脑安装 Node.js）
npm run build

# 如仅需轻量代码包（不内置 node.exe）
node scripts/package.mjs --no-runtime
```

打包后根目录极其清爽：
- `start.bat` / `guide.bat` / `start.sh`（自动优先使用内置 `runtime/node.exe`）
- `runtime/`（内置独立 Node.js 运行时）
- `app/`（应用代码与 `node_modules`）
- `data/`（运行时自动生成，本地 AES-256-GCM 加密存储密钥与项目记录）

打开浏览器访问 `http://127.0.0.1:3456`，点击右上角的 **AI 接入设置** 填写任意预置 API 的 Key（或直接切换到已安装的本地 CLI），点击 **测试连通性** 通过即可开始使用。

## 统一 CLI 接口用法

除了 Web 界面，你也可以在终端或脚本中直接调用统一 CLI：

```bash
# 查看所有预置和自定义 AI 接入
node bin/ai-cli.js providers list

# 切换默认 AI 接入
node bin/ai-cli.js providers use deepseek

# 测试当前或指定 AI 接入是否连通
node bin/ai-cli.js test --provider deepseek

# 统一调用接口（返回统一 JSON 格式）
node bin/ai-cli.js call --prompt "用一句话解释什么是提示词工程"

# 只输出纯文本结果
node bin/ai-cli.js call --prompt "你好" --raw

# 通过 stdin 传入 JSON 请求（Web 后端与其他程序调用模式）
echo '{"prompt":"你好","expectJson":false}' | node bin/ai-cli.js call --stdin

# 直接在终端运行交互式提示词引导生成
npm run guide
```

## 运行测试

```bash
npm test
```
