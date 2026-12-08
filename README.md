# 知研｜自主研究工作台

**Zhiyan Research Studio** is a Node.js research agent for turning a broad question into a planned, sourced, multi-step research project and a structured report.

知研提供项目管理页与对话页，支持任务拆解、网页检索、证据整理、引用复核和研究报告生成。它使用项目内自研的任务与工作流模块，不依赖 LangGraph。

## 能力概览

- **研究编排**：将研究目标拆成阶段和子任务，跟踪状态、依赖与执行进度。
- **网页研究**：通过 Tavily 搜索和提取网页内容，保留搜索来源供答案引用。
- **证据复核**：对答案中的重要事实声明进行引用检查；发现证据不足时，尝试修订并再次复核，仍有疑问的内容会标记为 `needs_review`。
- **研究界面**：提供项目管理、对话、实时状态、搜索结果和报告查看入口。
- **模型接入**：默认使用本地 LM Studio，也可以配置 OpenRouter。
- **记忆与报告**：包含短期、长期和情景记忆模块，并生成包含答案、发现、来源和复核信息的 Markdown 报告。

## 技术栈

| 层 | 技术 |
|---|---|
| Runtime / API | Node.js, Express |
| 实时通信 | WebSocket (`ws`) |
| 前端 | HTML, CSS, Vanilla JavaScript |
| LLM | LM Studio OpenAI-compatible API, OpenRouter |
| Web search | Tavily |
| Tests | Node.js `node:test` |

## 快速开始

### 环境要求

- Node.js 20 或更新版本
- npm
- LM Studio 本地模型服务，或 OpenRouter API Key
- Tavily API Key（网页搜索需要）

### 安装和构建

```bash
git clone https://github.com/pengwantingz123-create/zhiyan-research-agent.git zhiyan-research-agent
cd zhiyan-research-agent
npm ci
npm run build
```

### 配置并启动

Windows PowerShell：

```powershell
$env:TAVILY_API_KEY = "your-tavily-api-key"
# 使用 OpenRouter 时再设置；使用 LM Studio 可不设置
$env:OPENROUTER_API_KEY = "your-openrouter-api-key"
npm start
```

macOS / Linux：

```bash
export TAVILY_API_KEY="your-tavily-api-key"
# 使用 OpenRouter 时再设置；使用 LM Studio 可不设置
export OPENROUTER_API_KEY="your-openrouter-api-key"
npm start
```

默认模型服务地址为 `http://localhost:1234`，模型名配置在 `src/index.js`。启动前请在 LM Studio 中加载对应模型并启动本地 API 服务。需要使用 OpenRouter 时，在页面设置中选择 OpenRouter，并在启动服务前配置 API Key。

打开以下页面：

- 项目管理：<http://localhost:8080/>
- 对话研究：<http://localhost:8080/chat.html>
- 高级控制台：<http://localhost:8080/enhanced>

## 使用示例

可以输入一个开放研究问题，例如：

```text
比较 RAG、GraphRAG 和 Agentic RAG 的架构、适用场景和主要局限，并给出来源。
```

项目页会显示研究状态、子任务进度、搜索结果和生成报告。对话页适合连续追问和快速研究。

## 开发与测试

```bash
npm test
npm run build
```

测试使用内置 Mock，不需要调用真实模型或搜索 API。真实研究任务需要本地模型或 OpenRouter，以及 Tavily 搜索服务。

项目还包含可选的 DeepResearch Bench 子集运行器：

```powershell
$env:TINY_AGENT_BENCH_TASK_IDS = "11,16,20,47"
node evaluation/run-deepresearch-bench.mjs
```

基准运行需要已启动的服务和可用的模型、搜索 API。当前项目没有生成官方 RACE/FACT 排名分数；不要把探索性子集结果表述为官方成绩。评测生成的逐题记录、报告和本机运行数据不会随仓库提交。

## 项目结构

```text
src/
  core/       Agent 编排、任务管理、规划、报告和恢复逻辑
  llm/        模型客户端与供应商接入
  memory/     记忆和上下文管理
  tools/      搜索、网页提取和文件工具
  ui/         项目页、对话页和高级控制台
  index.js    Express / WebSocket 服务入口
tests/        单元与集成测试
evaluation/   基准任务定义与运行器
```

## 配置说明

- `TAVILY_API_KEY`：网页搜索所需。
- `OPENROUTER_API_KEY`：使用 OpenRouter 时所需。
- LM Studio 默认地址与模型名：见 `src/index.js`。
- `npm run build` 会将 `src/ui` 的项目页和对话页构建到 `dist/`；`dist/`、`node_modules/`、研究输出和评测结果均由 `.gitignore` 排除。

## 当前边界

- 自动引用复核是模型辅助检查；`needs_review` 内容应结合来源原文人工确认。
- 默认服务面向本机开发和演示环境。部署到公开网络前，应自行配置身份验证、访问控制和服务密钥管理。

## License

MIT，详见 [LICENSE](LICENSE)。
