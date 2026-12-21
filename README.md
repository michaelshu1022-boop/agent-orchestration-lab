# Agent Orchestration Lab — Build. Experiment. Discover.

面向 **Multi-Agent Orchestration & LLM Task Orchestration** 的交互式 Studio 实验与学习平台。融合 **Playground 探索体验**（Dashboard、Agent Arena 实时协作仿真、Strategy Lab 多策略对比、5 步 Agent Workshop、Discovery 挑战与成就）与 **7 大工程实验室**（架构学习、任务拆解 DAG、智能调度、执行可视化、结果评估、持续执行、学习模式）。

> 默认开箱即用：采用 Studio 浅色默认 + 深色一键切换主题、侧边栏导航与 `⌘K` 命令面板；内置事件驱动浏览器 **Mock Engine**，无需后端或 API Key 即可完整体验全部功能，同时支持在设置抽屉中连接本地 **FastAPI + LangGraph** 后端。

---

## Playground 探索工作区（5 大模块）

1. **Dashboard（总览控制台）**：展示 6 大色彩角色 Agent 阵容、推荐 Agent Team 一键启动、真实实验历史记录、精选挑战与实验室成就进度。
2. **Agent Arena（多 Agent 实时仿真竞技场）**：支持 `Collaborative` / `Competitive` / `Debate` / `Hierarchical` 四种协作模式；基于标准 §7.1 `AgentExecutionEvent` 事件流驱动纯 SVG + GSAP 节点状态与消息包流动动画；支持组建自定义团队、Token 预算护栏与人工审批门控。
3. **Strategy Lab（多策略对比与 What-if 实验台）**：在同一目标与团队下对比 `Sequential`、`Parallel`、`Hierarchical`、`Debate`、`Supervisor`、`Swarm` 六种编排策略；支持 Token 预算、模型覆盖与 Temperature What-if 模拟，输出 7 维实测指标矩阵、可视化柱状对比、真实事件轨迹检查与最佳策略收藏。
4. **Agent Workshop（5 步角色创建工坊）**：通过 `Identity → Intelligence → Skills → Memory → Behavior` 五步向导创建并持久化自定义 Agent Profile，右侧实时预览角色卡片并支持收藏管理与一键送入 Arena。
5. **Discovery（探索中心、挑战、成就与收藏）**：集成精选实验、工作流模板、策略配方、6 项基于真实运行事件判定的挑战任务、6 项进度可追踪成就以及本地收藏体系。

---

## 工程实验室（7 大核心模块）

1. **架构学习（Architecture Studio）**
   - 交互式架构流程图（含 Evaluator 不通过回退重规划闭环），点击任意角色查看职责边界、输入输出、失败模式与仓库真实 LangGraph 源码片段，支持分步执行讲解。
2. **任务拆解实验室（Task Decomposition Lab）**
   - 内置 5 个高质量复杂任务预设与任意自然语言目标拆解，实时展示通过 Schema 校验的结构化 JSON、依赖关系列表与纯 SVG 可编辑 DAG（拖拽节点、端口连线、环检测拒绝与环路径高亮、双向同步）。
3. **智能调度实验室（Smart Scheduler & Routing Lab）**
   - 配置 5 类 Agent（Research / Coder / Analyst / Writer / Critic）与模型池（Mock 三档 + OpenRouter / Groq / Gemini 预设），在 `balanced` / `quality` / `cost` / `speed` 路由策略间切换并即时查看路由理由；支持并行泳道可视化与 `开始 / 暂停 / 继续 / 单步 / 重试 / 重置 / 倍速` 完整运行控制。
4. **执行可视化（Live Execution Visualizer）**
   - 统一事件流驱动只读 DAG 与 GSAP 任务包沿边流动动画；实时统计完成数、失败数、最大并行度、Token 用量、耗时与估算成本；点击任意事件或节点查看完整输入输出与模型详情。
5. **结果评估实验室（Aggregation & Evaluation Lab）**
   - 展示 Aggregator 按拓扑顺序合并分支产出的过程，以及 Evaluator 四维度（完整性、一致性、目标覆盖度、结构格式）逐项评分；内置 **失败注入实验**、**动态插入任务** 与一键复现 **「评估失败 → 重规划 → 复评通过」** 预设（固定 `seed=77`）。
6. **持续执行实验室（Persistent Execution Lab）**
   - 模拟 AI Agent 围绕长期目标执行 **Goal → Planning → Execution → Verification → Reflection → Replanning → Execution** 持续闭环，协作角色涵盖 **Planner、Executor、Evaluator、Memory、Checkpoint、Loop Controller**。
   - **明确退出边界（非无限循环）**：Loop Controller 在每轮前后严格校验 `completed`、`max_iterations`、`budget_exhausted`、`timeout` 与 `user_terminated`。
   - **3 个内置实验**：1) 自动开发 Vue 项目并持续测试修复（`vue-auto-dev`）、2) 全球宏观经济数据持续补充与研报生成（`macro-econ-research`）、3) 复杂任务故障根因分析、重规划与检查点恢复（`failure-recovery-replan`）。
   - **持久化与故障恢复**：前端通过 `localStorage`（`aol-v1-persistent-state`）跨刷新保存任务与检查点，后端通过 SQLite（`backend/app/persistent/store.py`）持久化运行状态与 Checkpoint，并通过 `/ws/persistent` 实时推送事件。
   - **人工介入（Human-in-the-Loop）**：支持中/高风险关键操作审批或拒绝、运行中动态增删/修改计划、向 Memory 注入人工指导、手动触发故障恢复、从任意历史 Checkpoint 恢复以及强制终止。
7. **学习模式与检查抽屉（Guided Learning Mode & Inspector）**
   - 10 个基于真实运行事件判定的循序渐进学习任务，进度与最近计划自动保存至浏览器 `localStorage`；检查抽屉支持按组件过滤运行日志并与真实后端源码对照。

---

## 项目结构

```text
agent-orchestration-lab/
├── frontend/               # Vue 3 + TypeScript + Vite + GSAP（纯 SVG DAG，内置 Mock Engine）
│   └── src/
│       ├── contracts/      # 统一协议类型与 OrchestrationEngine 接口
│       ├── engine/         # 浏览器 Mock Engine、Live WebSocket Client、路由与预设
│       ├── stores/         # Vue 组合式共享状态（LabStore / PersistentStore / PlaygroundStore，localStorage 持久化）
│       └── components/     # 5 个 Playground 模块 + 7 个工程实验室、侧边栏、⌘K 命令面板与检查抽屉
├── backend/                # Python 3.13 + FastAPI + LangGraph + Pydantic v2（uv 管理）
│   ├── app/
│   │   ├── main.py         # REST API (/api/health, /api/decompose, /api/models, /api/presets)
│   │   ├── ws.py           # WebSocket 控制会话 (/ws/run)
│   │   ├── persistent/     # 持续执行实验室：LangGraph 循环、SQLite Checkpoint、/ws/persistent
│   │   ├── schemas.py      # Pydantic v2 统一协议模型与 DAG 校验
│   │   ├── graph/          # LangGraph StateGraph 与并发调度器
│   │   ├── providers/      # OpenAI 兼容多模型路由与环境变量 Key 读取
│   │   └── mock/           # 确定性后端 Mock Planner / Worker / Evaluator
│   └── tests/              # pytest 自动化测试
├── shared/                 # 导出的 JSON Schema 与示例事件流（normal_run / replan_run）
├── DESIGN.md               # 界面设计规范与动效约束
└── vercel.json             # Vercel 纯静态前端部署配置
```

---

## 本地启动

### 1. 前端（无需后端即可完整运行）

要求：Node.js >= 20、npm >= 10。

```bash
cd frontend
npm install
npm run dev
```

常用前端校验与构建命令：

```bash
cd frontend
npm run typecheck
npm run build
npm run preview
```

### 2. 后端（可选，用于体验 Live FastAPI + LangGraph 模式）

要求：Python >= 3.13、[uv](https://docs.astral.sh/uv/)。

```bash
cd backend
uv sync
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

运行后端测试：

```bash
cd backend
uv run pytest -v
```

---

## Mock 与 Live 模式切换

- **默认 Mock 模式**：前端页面加载时默认使用浏览器内置 `MockBrowserEngine`，**不会在页面加载时自动探测或请求本地后端**，确保静态部署零控制台报错。
- **手动切换 Live 模式**：
  1. 启动本地 FastAPI 后端（默认 `http://127.0.0.1:8000`）。
  2. 点击页面顶部右上角 **「设置」** 按钮打开设置抽屉。
  3. 填写后端服务地址并点击 **「连接后端」**。
  4. 连接成功后，顶部模式徽标将切换为 `Live FastAPI + LangGraph`，任务拆解与 WebSocket 运行事件由后端真实驱动；若后端不可达或会话断开，系统将平滑回退至浏览器 Mock Engine 并显示提示。
- **外部模型 API Key 安全说明**：
  - 前端不采集、不保存、不传输任何第三方 API Key。
  - 若需后端调用真实模型，请复制 `backend/.env.example` 为 `backend/.env`（或设置服务端环境变量），配置 `OPENROUTER_API_KEY`、`GROQ_API_KEY` 或 `GEMINI_API_KEY`。未配置 Key 时后端自动以确定性 Mock 模式运行。

---

## 运行能力与边界透明说明

| 能力模块 | 浏览器 Mock Engine（默认开箱即用） | Live FastAPI + LangGraph 后端（可选连接） |
| --- | --- | --- |
| 任务拆解 / DAG 编辑 / 智能调度 / 执行可视化 / 结果评估 | 完整支持（确定性事件流 + 重试 + 重规划） | 完整支持（`/api/decompose` + `/ws/run` + OpenAI 兼容多模型） |
| 持续执行实验室（7 阶段循环 + Checkpoint + 审批） | 完整支持（`localStorage` 持久化检查点与状态） | 完整支持（`/ws/persistent` + SQLite 持久化 Checkpoint） |
| Agent Arena（4 模式协作 + §7.1 事件流 + 审批） | 完整支持（事件驱动 `PlaygroundMockEngine`） | 待接入独立多 Agent Arena 后端 Runtime |
| Strategy Lab（6 策略对照 + What-if + 7 维指标） | 完整支持（真实 §7.1 事件轨迹聚合计算） | 待接入服务端并行评测 Runner |
| Agent Workshop / 挑战 / 成就 / 收藏 | 完整支持（`localStorage` 本地持久化） | 本地存储生效，外部工具/社区云端分享待接入后端 Runtime |

---

## Vercel 静态部署

仓库根目录已包含 [`vercel.json`](./vercel.json)，将项目直接导入 Vercel 即可完成纯静态构建与部署（无需 Python 环境）：

- **Framework Preset**: Vite
- **Install Command**: `cd frontend && npm ci`
- **Build Command**: `cd frontend && npm run build`
- **Output Directory**: `frontend/dist`
- **SPA Fallback**: 所有路由重写至 `/index.html`
