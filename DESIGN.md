# Design System: Agent Orchestration Lab (Studio Upgrade)

> **Positioning:** Multi-Agent Orchestration Playground — *Build. Experiment. Discover.*
> **Target Viewports:** Desktop-first (`1440×900` primary, `1280×800` compact studio)
> **Design Language:** Linear (precision & typography) + Sim (workspace clarity) + Teenage Engineering (tactile color identity & playfulness)

---

## 1. Visual Theme & Dual Mode (Light-First + Dark Toggle)

The studio opens in a **warm editorial light theme** (`data-theme="light"`, persisted via `aol-v1-theme`) that feels like a modern creative engineering instrument, with a one-click **dark studio toggle** (`data-theme="dark"`).

- **Light Studio Neutrals (`:root`)**:
  - `--bg-canvas: #F7F7F5` — Warm editorial paper canvas
  - `--bg-panel: #EFEFEB` — Sidebar, rails, and secondary studio panes
  - `--bg-surface: #FFFFFF` — Elevated cards, interactive nodes, and primary controls
  - `--bg-active: #E8E8E2` — Active list rows and pressed neutral surfaces
  - `--bg-well: #F2F2EE` — Recessed code wells, telemetry logs, and JSON tracks
  - `--border-subtle: #E2E2DC` / `--border-button: #D5D5CE` / `--border-active: #BCBCB4`
  - `--ink-primary: #20211F` / `--ink-secondary: #626660` / `--ink-muted: #777A75`
- **Dark Studio Neutrals (`:root[data-theme="dark"]`)**:
  - `--bg-canvas: #111318`, `--bg-panel: #161920`, `--bg-surface: #1D212A`, `--bg-active: #252A36`, `--bg-well: #13161D` (zero pure black)
  - `--border-subtle: #282E3B` / `--border-button: #32394A` / `--border-active: #444D63`
  - `--ink-primary: #F4F4F2` / `--ink-secondary: #969CA8` / `--ink-muted: #6C7382`
- **Primary Accent (Restrained Studio Violet)**:
  - Light: `--accent-primary: #7767F8` (hover `#6555E6`, tint `rgba(119, 103, 248, 0.10)`)
  - Dark: `--accent-primary: #9B8CFF` (hover `#AD9FFF`, tint `rgba(155, 140, 255, 0.15)`)
  - Strictly used for primary CTAs, active indicators, and focus rings — **never** full-page purple gradients or neon outer glows.

---

## 2. Agent Identity Palette (Teenage Engineering Tactile Tokens)

Each Agent archetype carries a calibrated identity color with a paired soft tint for badges, graph nodes, and communication trails:

| Archetype | Role | Light Ink / Raw | Soft Tint |
| --- | --- | --- | --- |
| `researcher` | 信息搜集与分析 | `#3D8CE8` (`#65A8F5`) | `rgba(101, 168, 245, 0.14)` |
| `strategist` | 策略制定 | `#7767F8` (`#7767F8`) | `rgba(119, 103, 248, 0.13)` |
| `executor` | 任务执行 | `#2FA87F` (`#62C6A2`) | `rgba(98, 198, 162, 0.15)` |
| `critic` | 质量检查 | `#DF823E` (`#F4A66B`) | `rgba(244, 166, 107, 0.16)` |
| `judge` | 结果评估 | `#C49B1A` (`#EBCB68`) | `rgba(235, 203, 104, 0.18)` |
| `coordinator` | 团队协调 | `#D96594` (`#EF91B5`) | `rgba(239, 145, 181, 0.16)` |

---

## 3. Semantic Execution Statuses

Every status pairs color with a distinct geometric SVG shape and Chinese label (never color alone):

- `pending`: `#6E7278` (hollow circle)
- `waiting`: `#B8791F` (clock mark)
- `ready`: `#2F7BD4` (hollow right triangle)
- `running`: `#6858E8` (segmented activity ring)
- `completed`: `#248F6C` (sharp checkmark)
- `failed`: `#C94A4A` (cross)
- `retrying`: `#C9722E` (return-arc arrow)
- `skipped`: `#7A7E85` (slashed circle)

---

## 4. Typography, Geometry & Elevation

- **UI Sans:** `'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif`
- **Monospace (Logs, JSON, Code, Metrics):** `'JetBrains Mono', 'Fira Code', 'SFMono-Regular', ui-monospace, monospace` with mandatory `font-variant-numeric: tabular-nums` on every metric counter.
- **Varied Geometric Radii (avoid monotonous identical boxes):**
  - `--radius-card: 12px` (featured studio cards, agent profile cards)
  - `--radius-panel: 8px` (embedded wells, inspectors, popovers)
  - `--radius-control: 6px` (buttons, inputs, compact toolbar items)
  - `--radius-pill: 9999px` (filter pills, status tags, role chips)
- **Tactile Shadows:** `--shadow-card` (subtle layered elevation on white cards in light mode), `--shadow-float` (command palette & floating menus), `--shadow-drawer` (slide-over inspectors).

---

## 5. Motion & Real-Data Honesty (GSAP 3 + Vue 3)

- All complex choreography uses GSAP 3 scoped inside `gsap.context()` with `gsap.matchMedia()` respecting `(prefers-reduced-motion: reduce)` and `ctx.revert()` in `onUnmounted`.
- Never use `clearProps: 'transform'` on positioned SVG `<g>` nodes.
- **Event-Driven Only:** Node transitions, message packets along SVG edges, and timeline entries are strictly driven by emitted runtime events (`RunEvent`, `PersistentEvent`, or `AgentExecutionEvent`). Mock runs are explicitly badged as `Mock Engine` and never fake backend capabilities.
- **Strict Rules:** Zero emojis anywhere in UI text; no full-page gradients, no heavy glassmorphism blur blobs, no neon glow shadows, and no automatic localhost backend probing on page load.
