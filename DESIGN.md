# Design System: Agent Orchestration Lab

> **Target Viewport:** Desktop-only (`1440×900` primary laboratory viewport, `min-width: 1280px`)
> **Architecture:** Precision Technical Laboratory — Dark Instrument Interface
> **Applies To:** All frontend workstreams (B, C, D) in `/home/box/agent-orchestration-lab/frontend`

---

## 1. Visual Theme & Atmosphere

Agent Orchestration Lab is designed as a **precision engineering instrument panel and interactive schematic workbench** rather than a marketing site or generic SaaS dashboard. The interface feels calm, disciplined, and legible under continuous analytical use: dark layered charcoal-slate surfaces eliminate glare, crisp 1px structural rules define spatial zones without heavy boxes, and a single muted cerulean accent directs focus to active execution paths.

- **Density:** `6 / 10` — Laboratory Balanced-Dense. Enough structured telemetry and control density to inspect an orchestration pipeline at a glance without cramped text or decorative filler.
- **Variance:** `5 / 10` — Structured Asymmetric. Split-pane and master-detail workbench layouts where the primary canvas dominates and secondary configuration/inspection rails occupy calibrated widths.
- **Motion:** `6 / 10` — Instrumental Choreography. Motion communicates live state transitions (task packets traveling along DAG edges, node state switches, staggered event logs, evaluation score reveals) and never performs idle decorative looping.
- **Visual Hierarchy (Strict Order):**
  1. **Task Flow (DAG)** — Central focal point on the deepest recessed canvas.
  2. **Agent & Model Status** — Immediate structural cues via geometric icons, status pills, and route badges.
  3. **Execution Process & Telemetry** — Chronological event stream, structured JSON, logs, and evaluation checks.

---

## 2. Color Palette & Roles

All neutrals adhere strictly to a single cool zinc-slate ramp (no warm/cool gray drift, **no pure black `#000000`**).

### Base Neutrals & Surfaces
- **Obsidian Lab Canvas** (`#0B0D11`) — Deepest viewport background and DAG schematic canvas bay.
- **Graphite Instrument Panel** (`#11141B`) — Top command bar, side rails, slide-over drawers, and primary workbench panes.
- **Elevated Slate Surface** (`#171B24`) — DAG node bodies, interactive toolbars, secondary buttons, and hover states.
- **Active Slate Surface** (`#1E2430`) — Pressed controls, active list rows, and elevated popover fills.
- **Recessed Telemetry Well** (`#0E1117`) — Code editors, JSON viewers, event log tracks, and text inputs.
- **Hairline Structural Rule** (`#242A36`) — 1px structural dividers, panel separators, and subtle DAG grid ticks.
- **Active Structural Rule** (`#364054`) — Hovered borders, selected container outlines, and DAG edge idle strokes.

### Typography Ink
- **Alabaster Instrument Ink** (`#ECEFF4`) — Primary headings, node titles, active tab labels, and primary metrics.
- **Muted Titanium** (`#9AA4B5`) — Secondary copy, descriptions, routing explanations, and inactive tab labels.
- **Subtle Graphite Label** (`#667185`) — Timestamps, sequence numbers, disabled controls, and schematic axis ticks.

### Singular Primary Accent (Saturation < 80%, Non-Purple)
- **Calibrated Cerulean** (`#3B82A6`) — Primary CTA button fill, active navigation underline, active edge paths, and execution focus strokes.
- **Cerulean Highlight** (`#5CA4C9`) — Primary button hover state, keyboard focus ring, and active task packet core.
- **Cerulean Mist Tint** (`rgba(59, 130, 166, 0.14)`) — Selected row fill, active tab pill fill, and subtle active-node tint (flat, no outer glow).

### Semantic Task & Verification Statuses
Every status color uses restrained saturation and **must always be accompanied by both a text label and a distinct geometric icon shape** (never color alone):

| State | Descriptive Name | Hex | Tint Surface | Required Geometric Icon |
| --- | --- | --- | --- | --- |
| `pending` | Neutral Slate | `#7A8599` | `rgba(122, 133, 153, 0.12)` | Hollow circle |
| `waiting` | Muted Ochre | `#B88E4A` | `rgba(184, 142, 74, 0.14)` | Clock / hourglass mark |
| `ready` | Steel Teal | `#4F919E` | `rgba(79, 145, 158, 0.14)` | Right-pointing hollow triangle |
| `running` | Calibrated Cerulean | `#4C98BF` | `rgba(76, 152, 191, 0.16)` | Segmented activity ring |
| `completed` | Sage Emerald | `#49946F` | `rgba(73, 148, 111, 0.14)` | Sharp checkmark |
| `failed` | Muted Crimson | `#C2585D` | `rgba(194, 88, 93, 0.15)` | Cross / alert diamond |
| `retrying` | Warm Amber | `#C78440` | `rgba(199, 132, 64, 0.15)` | Return-arc arrow |
| `skipped` | Dim Ash | `#5E6676` | `rgba(94, 102, 118, 0.12)` | Slashed circle |

---

## 3. Typography Rules

- **Display & UI Sans:** `"IBM Plex Sans", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif`
  - Technical precision with clean Chinese character harmonization.
  - **Headings:** Tight letter-spacing (`-0.02em`), controlled scale, hierarchy conveyed through weight (`600`) and contrast (`#ECEFF4`) rather than oversized banners.
  - **Page Title:** `18px` (`1.125rem`), weight `600`, line-height `1.3`.
  - **Section / Panel Heading:** `13px` (`0.8125rem`), weight `600`, letter-spacing `0.02em`, uppercase for English technical labels or normal case for Chinese labels.
  - **Body Copy:** `13.5px`–`14px`, weight `400`, line-height `1.55`, secondary color `#9AA4B5`, max reading measure `65ch`.
- **Monospace (Telemetry, Code, JSON, Logs, Numbers):** `"JetBrains Mono", "Fira Code", "SFMono-Regular", ui-monospace, monospace`
  - Mandatory `font-variant-numeric: tabular-nums` on every counter, latency (`ms`), token count, USD estimate, sequence ID, and timestamp so numbers never jitter during live execution.
  - Code & JSON editor text: `12.5px`, line-height `1.55`.
- **Banned Fonts:** `Inter` and all serif fonts (`Times New Roman`, `Georgia`, `Garamond`, `Palatino`) are strictly forbidden.

---

## 4. Component Stylings

- **Geometry & Corners:**
  - Structural panels, DAG nodes, inputs, and code wells use **subtly machined corners** (`6px`).
  - Buttons, badges, and filter chips use **crisp compact corners** (`4px`).
  - Full circular geometry (`9999px`) is reserved strictly for DAG connection ports and small status dots.
- **Depth & Elevation:**
  - Flat layered surfaces differentiated by luminance step (`#0B0D11` → `#11141B` → `#171B24`) and crisp `1px solid #242A36` hairline borders.
  - No neon outer glows and no heavy drop shadows on inline panels.
  - Slide-over drawers and modal overlays use a single cool-tinted elevation shadow (`0 16px 40px rgba(4, 6, 10, 0.65)`) over a translucent dark scrim (`rgba(7, 9, 13, 0.58)`).
- **Buttons:**
  - Height `32px` (compact toolbar) or `36px` (primary panel CTA), horizontal padding `12px`–`14px`, font-weight `500`, `13px`.
  - Tactile `transform: translateY(1px)` on `:active`; crisp `2px solid #5CA4C9` outline with `2px` offset on `:focus-visible`.
  - **Primary:** Calibrated Cerulean (`#3B82A6`) fill, `#F4F7FA` text; hover `#4A93B8`.
  - **Secondary:** Elevated Slate (`#171B24`) fill, `1px solid #2C3444`, `#ECEFF4` text; hover `#1E2430`.
  - **Ghost:** Transparent fill, `#9AA4B5` text; hover `#171B24` and `#ECEFF4`.
  - **Danger:** `rgba(194, 88, 93, 0.14)` fill, `1px solid rgba(194, 88, 93, 0.45)`, `#E08B90` text.
- **Panels & Dividers (No Card-in-Card):**
  - Replace nested cards with full-height split panes separated by `1px solid #242A36` rules and section header bars (`38px` height, `border-bottom: 1px solid #242A36`).
- **Inputs, Selects & Textareas:**
  - Explicit label placed above the field (`12px`, `#9AA4B5`, `margin-bottom: 6px`); validation error text placed directly below in Muted Crimson (`#E08B90`) with specific field path when validating JSON.
  - Interior fill `#0E1117`, `1px solid #242A36`, focus border `#5CA4C9`. No floating placeholder labels.
- **Badges & Mode Indicator:**
  - Flat compact pills (`24px` height, `4px` radius, `1px` subtle border) combining a small SVG icon or solid status dot + concise monospace or sans label.
  - Top header persistently displays either `Mock Engine` (Steel Teal tint) or `Live FastAPI + LangGraph` (Sage Emerald tint).
- **Loaders & Empty States:**
  - Loading uses dimension-matched skeletal bars with subtle horizontal opacity pulse — never generic spinning circles.
  - Empty states show a clean schematic placeholder outline, concise explanation of what populates the panel, and one direct action button.
- **DAG Canvas (Pure SVG + Vue):**
  - Background `#0B0D11` with subtle `24px` dot-grid pattern (`#1B202C` dots, radius `1px`).
  - Task nodes: `216px × 84px` crisp rectangular schematics (`rx="6"`), `#171B24` body, `1.5px` status-tinted border, left `3px` status bar, top row with monospace task ID + status badge/icon, middle row with task title, bottom row with assigned agent + model chip.
  - Input port (left center) and output port (right center): `10px` diameter sockets (`#11141B` fill, `1.5px` `#5CA4C9` stroke on hover/connect).
  - Edges: Smooth cubic Bezier curves (`1.5px` stroke, `#364054` idle, `#5CA4C9` active, `#C2585D` selected/cycle-rejected) with clean triangular arrowheads.

---

## 5. Layout Principles (Desktop `1440×900`)

- **Fixed Application Shell:** `100vw × 100vh` locked shell (`overflow: hidden` on root, internal pane scrolling via `overflow-y: auto`) so the top command bar, primary canvas, and control strip stay anchored without accidental page-level horizontal scroll (`scrollWidth <= 1440`).
- **Top Command Bar (`52px` height):**
  - Left: Minimal geometric mark (SVG schematic nodes) + `Agent Orchestration Lab`.
  - Center: 6 single-line module navigation tabs (`架构学习`, `任务拆解`, `智能调度`, `执行可视化`, `结果评估`, `学习模式`) with crisp active bottom rule.
  - Right: Learning progress counter (`Missions X/10`), persistent Engine Mode badge, `检查抽屉` (Logs & Source) toggle, and `设置` drawer toggle.
- **Asymmetric Workbench Grids (CSS Grid Only):**
  - **Architecture Studio:** `minmax(0, 1fr) 400px` — Interactive SVG pipeline schematic + playback bar on left; role detail + LangGraph code inspector on right.
  - **Task Decomposition Lab:** `320px minmax(0, 1fr) 370px` — Goal input & presets rail on left; interactive editable DAG canvas in center; live Pydantic JSON editor + dependency list on right.
  - **Smart Scheduler & Routing Lab:** `340px minmax(0, 1fr) 340px` — Agent/Model/Policy configuration rail on left; live scheduling DAG (showing parallel lanes & waiting dependencies) + run transport bar in center; per-task routing assignments & rationales on right.
  - **Live Execution Visualizer:** `minmax(0, 1fr) 400px` with bottom `210px` live timeline/event stream — Read-only animated DAG + real-time run telemetry header on left; selected task/agent I/O & token inspector on right.
  - **Aggregation & Evaluation Lab:** `minmax(0, 1fr) 420px` — Aggregated artifact builder + failure injection / dynamic task insertion controls on left; Evaluator rubric checks, score readout, and replan loop trace on right.
  - **Guided Learning Mode:** `360px minmax(0, 1fr)` — Mission progression checklist & progress summary on left; active mission guide, concept breakdown, real-world scenario, and direct lab jump CTA on right.
- **No `calc()` Flexbox Hacks & No 3-Equal-Card Grids:** All multi-column compositions use explicit CSS Grid tracks with `1px` borders or calibrated `12px`–`16px` gaps.

---

## 6. Motion & Interaction (GSAP)

All choreography is powered by **GSAP 3** inside Vue 3 `<script setup>` lifecycle hooks:

- **Lifecycle & Scoping:** Always initialize inside `onMounted` with `const ctx = gsap.context(() => { ... }, rootRef.value)` and always call `ctx?.revert()` inside `onUnmounted`.
- **Reduced Motion:** Wrap animated transitions with `gsap.matchMedia()` checking `(prefers-reduced-motion: reduce)`. When reduced motion is active, set `duration: 0` and swap state instantaneously.
- **Hardware-Accelerated Properties Only:** Animate exclusively `x`, `y`, `scale`, `autoAlpha` / `opacity`, and SVG `strokeDashoffset` / path-point coordinates. Never animate `width`, `height`, `top`, `left`, `margin`, or `padding`.
- **SVG Transform Safety:** Positioned SVG `<g>` nodes rely on static `transform="translate(x, y)"`. Never apply `clearProps: 'transform'` to positioned SVG groups; animate inner child `<g class="node-visual">` elements or opacity/stroke instead.
- **Orchestrated Timelines:**
  - **Dispatch → Execute → Return → Aggregate:** Use `gsap.timeline({ defaults: { ease: 'power2.out' } })` with named labels (`dispatch`, `execute`, `complete`).
  - **Packet Flow Along DAG Edges:** Spawn lightweight SVG `<circle>` packets whose `(cx, cy)` interpolate along the edge `<path>` via `pathEl.getPointAtLength(progress * totalLen)` driven by a GSAP tween; pause/resume hooks synchronize directly with active timeline instances (`tl.pause()` / `tl.resume()`).
  - **Event Log & Check Reveal:** New event rows and evaluation rubric items animate in with `{ autoAlpha: 0, y: 6 }` → `{ autoAlpha: 1, y: 0, duration: 0.22, ease: 'power2.out' }` (stagger `0.04s` for batch reveals).
  - **Single-Step Precision:** In step mode, each single step triggers exactly one discrete node/packet transition corresponding 1:1 with the emitted `RunEvent`.

---

## 7. Anti-Patterns (Strictly Banned)

1. **Zero emojis** anywhere in UI labels, buttons, tabs, logs, mission titles, or status badges (use crisp `lucide-vue-next` or custom inline geometric SVGs).
2. **No `Inter` font** and **no serif fonts** anywhere in the UI.
3. **No pure black `#000000`** backgrounds or surfaces.
4. **No purple/indigo neon accents** and **no outer glow `box-shadow`s**.
5. **No large gradient headline text** or decorative glassmorphism blur blobs.
6. **No custom mouse cursors** or idle bouncing/floating decorative animations.
7. **No 3-equal-column feature card grids** and **no card-inside-card nesting**.
8. **No `LABEL // 2026` eyebrow strings**, no `"Scroll to explore"` filler, and no AI copywriting clichés (`Elevate`, `Seamless`, `Unleash`, `Next-Gen`, `赋能`, `极致`).
9. **No fabricated metrics or fake uptime/benchmark cards** — all displayed telemetry comes strictly from runtime `RunEvent` data; example model pricing is explicitly tagged `示例配置，可修改`.
10. **No developer terminal prompts in the UI** (never tell users "run uvicorn in terminal"); backend URL configuration lives cleanly inside the Settings Drawer.
