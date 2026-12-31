# Prompt Forge · 渐进式提示词引导精化工具

一个专注于**生成与精化提示词**（而不是直接生成成品）的本地工具。  
你只需写下一个笼统或初步的想法，AI 会自动拆解关键维度，通过**一步一步的卡片选择**引导你澄清意图，最终合成可直接复制给任意 AI 使用的专业提示词。

## 核心特点

- **统一 CLI 接口 + 跨模型统一 Skill 规范**：
  - 所有 AI 调用（远程官方 API、第三方中转、本地 `agy` / `codex` / `claude` / `gemini` / `ollama`）均通过统一的 `bin/ai-cli.js` 接口调度。
  - 内置跨模型统一规范 [skills/prompt-forge-unified/SKILL.md](skills/prompt-forge-unified/SKILL.md)，按模式（`plan` / `step` / `diagnose` / `synthesize` / `refine` / `explain`）自动注入统一角色边界、JSON 契约、选项专业度标尺与模板骨架，并自动过滤推理模型的 `<think>` 标签，使不同底座模型的回答高度一致。
- **内置常用预置 + 完全自定义**：
  - 预置 API：DeepSeek、OpenAI、Google Gemini 官方 API、通义千问 (DashScope)、智谱 GLM、硅基流动 (SiliconFlow)、Ollama 本地 API。
  - 预置本地 CLI：`agy`（Google Antigravity CLI）、`codex`、`claude`、`gemini`、`ollama`。
  - **Windows 应用目录自动探测**：即使 `codex`、`agy` 等命令未加入系统 `PATH`，也会自动扫描常见包管理器目录（npm/pnpm/bun/cargo/scoop/WinGet）、Windows 应用安装目录（`Programs` / `Program Files`）、IDE 扩展内置目录（VS Code / Cursor / Antigravity）、注册表 `App Paths` 与 MSIX 应用包并直接启动。
  - 支持在网页或命令行随时新增、修改、测试自定义 API 或自定义本地 CLI 命令。
- **动态多轮引导 + 4 档思考强度**：
  - 支持 **低（2–3 步）/ 中（4–5 步）/ 高（6–7 步）/ 事无巨细（8–10 步）** 四档思考强度，动态规划精化维度并按前文选择逐步追问。
  - 每个选项卡片内置 **`? 解释`** 按钮，可弹出独立小对话框让 AI 通俗解读并多轮追问，理解后一键选定。
  - 支持单选/多选卡片、自定义补充、跳过、回退修改、提前进入诊断、继续深挖一步。
- **生成前冲突需求诊断**：
  - 合成最终提示词前自动排查原始需求与各轮选择之间的互斥约束与张力，提供可落地的取舍方案，裁决结果以最高优先级写入最终提示词。
- **提示词工作台与项目管理**：
  - 支持切换 **Markdown 结构 / XML 标签 / 精简版 / System 模板** 与 **中 / 英文**，自动识别 `{{变量}}` 模板占位符并提供原需求分栏对比。
  - 支持微调保存、另存为、按项目分类筛选、搜索、置顶与版本快照（`v1` / `v2` / ...）回溯。
  - 本地 **AES-256-GCM** 认证加密存储 API Key，磁盘不留明文；自动兼容 Windows 系统根证书（`--use-system-ca`）。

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
