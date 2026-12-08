# PulseGrid 设计系统 · Swiss Neo-Flat

> 瑞士新扁平化工业遥测美学：**秩序来自网格、字阶与发丝线，而非装饰**。
> 实现位于 [`apps/web/src/styles/`](../apps/web/src/styles/)，可在运行后访问 `/design` 查看活体规范。

## 1. 绝对红线

| 禁止 | 原因 / 替代 |
|---|---|
| Tailwind / Bootstrap / AntD / Element / MUI / Chakra / Shadcn / DaisyUI 等任何样式或 UI 库 | 全部手写；`package.json` 依赖审计中仅允许 `d3-*` 纯数学模块 |
| 霓虹发光、`box-shadow` 光晕、大面积重阴影 | 层级 = 4 级表面微色阶 + 1px 发丝线；唯一阴影为悬浮层的 1 级“落影线” `--elev-float` |
| “科技蓝炫酷大屏”模板 | 唯一强调色为 Signal Vermilion（朱红），仅用于需要注意的信号；告警 P3 采用钢蓝灰而非亮蓝 |
| 比例数字 | 所有数据、排名、时间戳、百分比 `font-variant-numeric: tabular-nums slashed-zero` |

## 2. 层叠与文件职责

```css
@layer reset, tokens, base, components, utilities;
```

| 文件 | 层 | 职责 |
|---|---|---|
| `reset.css` | reset | 现代 reset（box-sizing、`text-wrap`、`dialog`、`[hidden]`、`scrollbar-gutter`） |
| `tokens.css` | tokens | oklch 双主题令牌、字号 / 间距 / 圆角 / 热区 / 层级 / 动效令牌、`@property` 注册 |
| `base.css` | base | 元素排印、焦点环、滚动条、表单基线、数字类 |
| `motion.css` | base | 过渡、View Transition 主题切换、keyframes、`<dialog>` `@starting-style` 进出、`prefers-reduced-motion` |
| `layout.css` | components | 外壳 Grid、Inspector `:has()` 推挤、面板 Container、**Subgrid 数据网格**、响应式降级 |
| `components.css` | components | 原子组件视觉语法：Button / Badge / Sev / Segmented / NavItem / Skeleton / Metric / Senti / LivePill |
| `utilities.css` | utilities | 极小工具类（`sr-only`、`text-2/3`、`tnum`、`hit-area`…），刻意克制 |

## 3. 色彩（oklch）

两套主题明度阶梯**镜像对称**，保证组件在双主题下对比关系一致。

| 角色 | Light · 瑞士印刷白 | Dark · 黑曜石遥测暗 |
|---|---|---|
| `--surface-0…3` | L 0.985 / 0.968 / 0.942 / 0.912（hue 90，暖纸白） | L 0.165 / 0.195 / 0.228 / 0.268（hue 260，冷近黑） |
| `--ink-1/2/3` | L 0.19 / 0.42 / 0.52（对比度 ≥ 16 / 8 / 5 : 1） | L 0.955 / 0.76 / 0.64（≥ 15 / 8 / 4.9 : 1） |
| `--accent` | `oklch(0.58 0.205 32)` | `oklch(0.70 0.175 38)` |
| `--sev-p1/p2/p3` | 红 / 琥珀 / 钢蓝灰 | 同色相，明度上调 |
| `--plat-1…8` | L 0.58 · C 0.10 · 色相等距 | L 0.72 · C 0.10 · 色相等距 |

- **平台色板等明度等彩度**，仅改色相 → 并置时没有“某平台天然更抢眼”的视觉偏置。
- **严重级别双通道编码**：颜色 + `P1/P2/P3` 字母，色觉障碍用户不依赖颜色。
- **主题切换**：`html[data-theme]`；未设置则跟随系统。首帧前由 `app.html` 内联脚本同步应用，杜绝闪烁；切换时使用 View Transitions 交叉淡化，不支持时降级为 `@property` 注册颜色令牌的插值。

## 4. 字体排印

- 西文 / 界面：`Inter → system-ui`；中文：`PingFang SC → HarmonyOS Sans SC → Microsoft YaHei UI → Noto Sans CJK SC`；等宽：`JetBrains Mono → SF Mono → ui-monospace → Cascadia Mono → Consolas`。**不引入外部字体请求**（隐私 + 首屏 + 离线可用）。
- 字阶：11 / 12 / 13 / 14 / 16 / 20 / 28 / 40 px（数据密集界面固定刻度），KPI 数字使用 `clamp()`。
- 中文正文行高 1.6，标题 1.15 + `-0.01em` 字距；小号大写标签 `0.08em` 字距。

## 5. 间距 / 圆角 / 热区

- 间距 4px 基线网格（`--sp-1 … --sp-16`）。
- 圆角 `2 / 4 / 8px`：新扁平 —— 徽章 2、控件 4、面板与抽屉 8。
- **Fitts's Law**：`--hit-min = 40px`（主）、`--hit-compact = 36px`（高密度下限）；视觉小于此值的控件使用 `.hit-area` 伪元素扩展命中区；导航项 ≥ 56px。

## 6. 动效

| 场景 | 技术 | 参数 |
|---|---|---|
| 榜单重排 | `svelte/animate` `flip` | 320ms · `cubic-bezier(.2,0,0,1)` |
| 数值滚动 / 筛选滑块 | `svelte/motion` `Spring` | `snappy {0.32, 0.78}` · `smooth {0.18, 0.86}` · `gentle {0.1, 0.9}` |
| Inspector 抽屉 / 命令面板 | WAAPI + `<dialog>` `@starting-style` | 220ms · `emphasized` |
| 悬停 / 按压 | CSS transition | 90ms |
| 主题 | View Transitions | 320ms |
| 骨架 | 平扁透明度呼吸 | 1.4s（无斜向流光） |

- 反馈全部 **< 400ms**（多尔蒂阈值）；微交互 ≤ 140ms。
- `prefers-reduced-motion: reduce`：所有时长置为 ~0，呼吸动画关闭，JS 动效通过 `prefersReducedMotion()` 直接跳到终态。

## 7. 布局与响应

- **外壳**：`nav(5) | topbar | workspace | inspector?`；滚动容器是 `.workspace`（非 `body`），所以抽屉开合、数据合入都不会重置滚动位置；`overflow-anchor: auto` 保证插入内容时视口稳定。
- **Inspector**：≥ 80rem 推挤工作区（`:has(> .inspector[data-open="true"])`）；52–80rem 覆盖；< 52rem 全屏；导航在 < 52rem 变为底部 Tab Bar。
- **Subgrid 数据网格**：父级定义列轨道，行 `grid-template-columns: subgrid`；容器宽度收窄时按信噪比依次折叠 `spark → trend/source/senti`，**永不出现横向滚动条**；标题允许 2 行并在悬停 / 聚焦 / 展开时完整显示。
- **Zero CLS**：`--row-h` 固定行高；Skeleton 使用与真实组件同一套 `grid-template-columns` 与行高；`scrollbar-gutter: stable`。

## 8. 交互法则落地清单

| 法则 | 落地 |
|---|---|
| 渐进式披露 | 列表仅 8 个高信噪比信号；点击 → 右侧 Inspector（时序曲线 / 跨平台报道 / R2 原文 / 原始 JSON / 评论抽样），上下文与滚动位置不丢失 |
| 希克定律 | 左侧导航恒 5 项；`Cmd/Ctrl+K` 命令面板承载一切其他入口（跳转 / 检索 / 主题 / 导出） |
| 菲茨定律 | 热区 ≥ 36–40px；常用操作位于边缘 / 角落（右上角 Token 解锁） |
| 多尔蒂阈值 | 筛选排序走客户端内存索引 + KV 缓存；异步加载使用 1:1 几何 Skeleton |
| 不打断阅读 | SSE 到达 → 顶部非侵入胶囊 `● 新增 N 条 · 点击合入视图`；「实时跟随 / 暂停锁定」一键切换；永不自动重置滚动 / 搜索词 / 抽屉 |
| 无强制登录 | 浏览零门槛；写操作经右上角 API Token 轻量解锁 |
| 无弹窗套弹窗 | Inspector 与命令面板互斥；任何时刻最多一个覆盖层 |
| 诚信 | `[模拟演练模式]` 带斜纹横幅 + 告警 `simulated` 标记，永不与真实数据混淆 |
