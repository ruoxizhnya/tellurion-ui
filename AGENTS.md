# AGENTS — tellurion-ui

> 本文件是**本仓**的唯一入口。判据：一个 agent 只 checkout 本仓，就知道「怎么构建、边界在哪、活在哪、禁止什么」。

## 1. 这是什么仓

**前端**（Vue 3 + Vite + Naive UI）+ playwright 端到端套件。只放呈现层：组件 / 交互 / 视觉规范、页面设计、e2e、前端构建与托管配置。

切分判据（DDD）：本仓只放「前端这个领域自己的东西」；「怎么算」在 core，「试什么/怎么试」在 agent。

## 2. 构建 / 测试

```bash
cd web
npm ci
npm run build        # vue-tsc -b && vite build
npm run lint
npm run typecheck
npm test             # lint:tests + vitest run
npm run test:coverage # 覆盖率门（阈值在 vitest.config.ts，CI 同样执行）
```

端到端（需要起齐服务：前端 :5173 / data-service :8081（由 `tellurion-data` 提供）/ analysis :8085）：

```bash
cd e2e
npm ci
npx playwright test          # AUD-61 已于 2026-11-10 收口，test.fixme 归零
```

**e2e 健康度按实测写、不要抄历史结论**：31 spec / 220 例。2026-11-13 **16:16 首跑 218 passed / 0 failed / 2 skipped**（5.9m）；同日 **18:20 复跑 211 passed / 7 failed / 2 skipped**（16.7m），7 条全在 data-sync 四件套，根因是 data-service **单 worker 串行 + 全局队列**被全市场级 `ohlcv_daily` 作业占住（**非 UI 回归**），已立单 `UI-E2E-SYNC-ISOLATION`（只立单未实施，见 `docs/TASKS.md` §一）。**data-sync 红先查队列深度再判定**。2 skipped 是 `auth-login-flow.spec.ts` 的鉴权形态与引导流程（栈为 open-access 且未提供 `E2E_AUTH_USER` / `E2E_AUTH_PASSWORD`，用例内写明环境跳过理由）。改用例前先读该用例的注释，7 条"红"已逐条分诊为**用例陈旧**（非产品缺陷），细节见 [归档](docs/archive/tasks-archive-2026-11.md#UI-PLAYWRIGHT-TRIAGE-2026-11-13)。

## 3. 边界（硬约束）

**允许**

- 组件 / 页面 / 交互 / 视觉规范（`docs/design/` 是唯一基准）
- e2e 用例与 helpers（含数据隔离）
- 前端构建与 nginx 托管配置

**禁止**

- **直连数据库**（任何形态：驱动、连接串、绕过 `/api` 的直连）
- **复制 `openapi.yaml`**：契约在 core（被 `//go:embed` 嵌进二进制，`GET /api/openapi.yaml` 直出），复制一份必然漂移
- 在 `web/` 里做服务端逻辑（BFF 是 dev 期便利，不是生产路径）
- 把 e2e 真失败改成"跳过/放宽断言"来变绿（AUD-61 的教训；`test.fixme` 只许用于**新发现的**已知红并带单号，不许用来消存量）

## 4. 依赖的契约版本

| 依赖 | 版本 | 说明 |
|---|---|---|
| 后端 HTTP API | 以 core 的 `openapi.yaml` 为唯一真相源 | **不复制、不手改**；契约变更由 core 侧先改 |
| `tellurion-agent` | — | 只经 `/api/{copilot,pipeline,explore,tools}` 反代，不感知拆仓 |

## 5. 活在哪、文档在哪

- **本仓主台账**：`docs/TASKS.md`（装**跨仓 / 运维 / 台账一致性**类单；结案条目在 `docs/archive/`）。主台账 §一 顶部**逐条列出当前开放项 ID**（2026-11-13 裁决后口径：**`UI-E2E-SYNC-ISOLATION`** 是唯一开放项，只立单未实施；`UI-INDUSTRY-ENTRY` / `UI-THEME-TOGGLE` 已由主任裁决——前者当期仅 API、不做界面，后者移除主题死控件——条目标 ✅ 并保留原文记录，不计开放项；当日 `UI-PLAYWRIGHT-TRIAGE-2026-11-13` / `UI-CI-COVERAGE` / `UI-FACTOR-RESEARCH-LABEL` / `UI-PAGE-INVENTORY` 已收口归档）。**UX 重构的开放 / 挂起项在子台账** `docs/design/stitch_quantlab_ux_redesign/TASKS.md`，主台账 §一 末尾**只列它们的 ID、不搬正文**；截至 2026-11-12 仍开放：**B-03 ✅ 2026-11-30、B-05 ✅ 2026-11-30（只读历史腿，消费 `/api/factor-analytics/*`；「等 core 因子读面」为过期陈述）、V-2 / V-3（测试债，归 AUD-61）、A-04 断言 2/8（主任 2026-10-14 裁决暂缓）**。判断「本仓还有什么没做」必须同时看主账 §一 与子台账两处，**不要引用任何时点的"0 open"结论**（2026-11-12 起该表述已多次过期）。**没有单号别开工。**
- 文档导航：`docs/README.md`；边界与依赖：`docs/ARCHITECTURE.md`；决策：`docs/adr/`。
- **前端设计系统**：`docs/design/index.md`（入口）；`docs/design/stitch_quantlab_ux_redesign/` 是重构子项台账（**装 UX 重构功能项**；跨仓 / 运维 / 台账一致性单在主台账 `docs/TASKS.md` §一，两处互不收录）。
- 跨仓背景（只读）：`tellurion:docs/TASKS.md`。

> 跨仓引用一律写 `repo:path` 纯文本，**不做可点击相对链接**。

## 6. 文档真相源（改功能前先看这里）

本仓的「功能边界」由三份文件钉住，**它们是唯一真相源，不是参考读物**：

| 维度 | 文件 |
|---|---|
| 数据形状（我拥有哪些表、谁能写） | `docs/db-schema.md` |
| 接口形状（对外暴露什么、错误码、幂等） | `docs/api-schema.md` |
| 流向与顺序（数据怎么走、哪里 fail-closed） | `docs/dataflow.md` |

**变更触发是硬约束**（完整表见 `docs/README.md` §3）：改表 → 改 `db-schema.md`；改接口 → 改 `api-schema.md`；改链路 → 改 `dataflow.md`；改分层 → 改 `ARCHITECTURE.md` + 一条 ADR；删档/迁移/换工具 → 一条 ODR。PR 里代码动了而对应文档没动，应被打回。
