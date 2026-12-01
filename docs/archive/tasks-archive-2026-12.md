# TASKS 归档 — tellurion-ui（2026-12）

> **本文件是 `docs/TASKS.md` 的历史归档，进 git、不删除**。收录范围 = 2026-12-01 起收口（✅）的 v2.0 门禁增量任务：原文、逐条判定、验收与破坏验证一并搬入；活跃台账只留指针。

> **检索方式**：按任务 ID `grep -n "<ID>" docs/archive/tasks-archive-2026-12.md`；按 commit `grep -n "<sha>" docs/archive/tasks-archive-2026-12.md`。

## 检索索引

| ID | 标题 | 收口日期 | commit / 正文所记哈希 | 证据链接 |
|---|---|---|---|---|
| UI-V2-P1D-V1-BASELINE-STATE | V1 基线冻结状态只读面板（三态显式） | 2026-12-01 | 见正文 | [原文](#UI-V2-P1D-V1-BASELINE-STATE) |

## UI-V2-P1D-V1-BASELINE-STATE · V1 基线冻结状态只读面板（三态显式）　✅ 收口（2026-12-01）

> 档 5（v2 门禁）· 来源：`tellurion-docs:docs/design/v2-0-target-architecture.md` §4「展示证据、未评估项、环境失败及 V1 / challenger 对照与回退状态」· 依赖：core `GET /api/champion/freeze`（I-V44.P6，`openapi.yaml:1402`）已生产装配

### ① 目标

v2 §4 的 UI 增量里，把**已有 core 读面支撑**的 V1 腿落到既有页面：只读展示 V1 基线冻结状态，三态（已冻结 / 未冻结 / 不可判定）互不顶替；不提供冻结 / 解冻写入口，不做前端推算。

### ② 上下文（实测）

- 读面：core `GET /api/champion/freeze`（`openapi.yaml:1402`，`getChampionFreezeState`；handler 在 core `20faa21`，阶段读面接线在 `a964c44`）。载荷 = `frozen` / `strategy_id?` / `identity_hash?` / `since?` / `actor?` / `reason?` / `reference?` / `unfrozen_at?` / `unfrozen_actor?` / `unfreeze_reference?` / `explain?` / `events[]`；不可判定时 `503` + `freeze_chain_broken` / `freeze_store_unavailable` / `freeze_state_undecidable` 三码。
- UI 侧此前零消费（`grep -ri champion web/src` 无命中）。
- §4 其余项已由 W6 批次落地：证据 = `ProvenancePanel` + `EvidenceProbe` + `/api/evidence`；未评估 = `VerdictBars`（`unassessed` 有否决权）+ `MonitorPanel`（`monitor_unavailable` / `undefined_metrics`）；环境失败 = `UI-V2-P1A-ENV-FAILURE-COLUMN` + `VerdictBars` 试验分账；回退 = `DatasetSnapshotPanel`（`fallback_state`）+ `MonitorPanel`（`regime.fallbacks`）。

### ③ 要求

1. 在既有 `/strategy-lab` 页顶部挂只读面板（不新增路由 / 导航项，不新建页面）。
2. 三态不得折叠：`200 + frozen:true` = 已冻结；`200 + frozen:false` = 未冻结，并明示「不等于基线已验收通过」；`503` / 网络失败 / `404` / `200` 缺布尔 `frozen` = 不可判定，**绝不**渲染成「未冻结」。
3. 字段缺席（含 `strategy_id` / `identity_hash` / `since` / `actor` / `reason` / `reference` / `events`）一律写「未登记」，不补 0 / 空白 / 默认值。
4. 不提供冻结 / 解冻写操作入口；不展示 challenger 对照（读面缺失，见下）。

### ④ 约束与非目标

不改后端、不重算冻结状态、不从 `docs/v1-champion.md` 或别的读面补字段；不改视觉基线页；不新增页面；不为 challenger 对照造占位 UI。

### ⑤ 验收（可机械执行）

- 用例：`web/src/components/strategy/ChampionBaselinePanel.test.ts` 10 例 + `web/src/api/champion.test.ts` 1 例全绿。
- 破坏验证（隔离副本 `web/.mut-champion-src` + 临时 vitest config，共享工作树不留假红）：
  - 去掉 `typeof res.frozen !== 'boolean'` 契约守卫 ⇒ **1 failed**（「200 但缺 frozen 字段」）；
  - 吞掉 `errorView` 分支（读面失败不渲染）⇒ **5 failed**（3 条 503 + 404 + 重试）；
  - 字段缺席改渲染 `'0'` ⇒ **1 failed**（「字段缺席写未登记」）。
  - 逐字节还原后 SHA256 一致（`AF4CBD9A…FCC0AB`），**11 passed**。
- `npm run typecheck` EXIT=0；`npm run build` EXIT=0（4356 modules）；`npm test` **73 文件 / 830 例**全绿；`npm run test:coverage` EXIT=0，全量 statements **73.32** / branches **63.61** / functions **70** / lines **74.17**（门槛 63 / 49 / 59 / 64），`api/champion.ts` **100/100/100/100**。`components/strategy/**` 不在 `vitest.config.ts` 的 coverage include（既有策略：非 backtest 渲染层由 e2e 承担），面板行为由 10 例组件用例覆盖。

### ⑥ 边界

展示层与类型映射在本仓；冻结 / 解冻写操作、身份 hash 构造与链校验归 core；challenger 对照读面缺失，需另立 core 单。

### 逐条判定（§4）

| §4 项 | 已有读面（实测） | 判定 | 本轮动作 |
|---|---|---|---|
| 证据 | `GET /api/backtest/{id}/provenance`（三 hash + seed + 执行口径）、`/api/evidence` | 能落，已落（11-30） | 无新增 |
| 未评估项 | verdict `unassessed`（否决权）、monitor `monitor_unavailable` / `undefined_metrics` | 能落，已落 | 无新增 |
| 环境失败 | verdict `failed_trials`（缺失时按同一语义从 attempts 现算） | 能落，已落（11-30） | 无新增 |
| 回退状态 | `GET /api/datasets/{hash}` 的 `fallback_state`；monitor `regime.fallbacks` | 能落，已落 | 无新增 |
| V1 腿（V1 / challenger 对照） | `GET /api/champion/freeze` | **能落** | **本轮落地** |
| challenger 腿 | **无** | 缺读面 | 记缺口，见下 |

### 跨仓缺口（challenger 对照）

- **缺端点**：当前 core openapi 只有 `/api/champion/freeze`、`/api/champion/strategies/{strategy}/stage`、`/api/champion/strategies/{strategy}/transitions/{to}`；**没有** challenger 结果读面或 V1↔challenger 对照读面（候选名 `GET /api/champion/challengers` / `GET /api/champion/compare`）。
- **缺字段**：champion 侧 `identity_hash` / `run_id` / `dataset_snapshot_hash` / 成本与样本区间；challenger 侧 `id` / `version` / `identity_hash`；同口径指标（`sharpe` / `max_drawdown` / `turnover` / `annual_return`，每个都要带「未评估」状态而不是缺省 0）；样本外窗口与 `oos_status`；对照结论 `verdict`（promote / hold / rollback）与证据坐标 `reference`；`generated_at`；读面失败码（如 `challenger_not_ready` / `compare_unavailable`）。
- **重开条件**：P2b「challenger 对照」解禁或门禁要求展示对照时，先立 core 单补上述端点与字段并进 openapi，再立 UI 单消费。**不得**用 `/api/backtest/compare` 拼装冒充 V1/challenger 对照：用户选的 run 不是 champion 身份，也没有同口径保证。

### 落地

- 新增 `web/src/api/champion.ts`：`getChampionFreezeState()` 只读 `GET /api/champion/freeze`，类型与 openapi 对齐。
- 新增 `web/src/components/strategy/ChampionBaselinePanel.vue`：
  - `200 + frozen:true` ⇒ 已冻结 + 策略 / 身份 hash / 时间 / 执行人 / 理由 / 证据坐标 + 冻结·解冻审计表；
  - `200 + frozen:false` ⇒ 未冻结 + `explain`，并明示「不等于基线已验收通过」；解冻字段存在时单列解冻记录；
  - `503` 三码分别给出原因，`404` 写「读面未提供」，网络失败可重试；以上一律不渲染状态位；
  - `200` 缺布尔 `frozen` ⇒ 契约违约告警，不按 `false` 处理；
  - 所有字段缺席写「未登记」；不提供写入口。
- `web/src/pages/StrategyHub.vue`：在既有页顶部挂载面板，不新增路由 / 导航项。

### 取证

```
npx vitest run src/api/champion.test.ts src/components/strategy/ChampionBaselinePanel.test.ts
Test Files  2 passed (2)
     Tests  11 passed (11)

npm run typecheck   → EXIT=0
npm run build       → EXIT=0 (vue-tsc -b && vite build, 4356 modules, 18.32s)
npm test            → Test Files 73 passed (73) / Tests 830 passed (830)
npm run test:coverage → EXIT=0
All files          | 73.32 | 63.61 | 70 | 74.17
  champion.ts      |   100 |   100 |   100 |   100
```

破坏验证（隔离副本，逐次还原）：

| 改坏点 | 结果 | 还原后 |
|---|---|---|
| 删契约守卫（缺 `frozen` 按 `false`） | 1 failed（契约违约用例） | 11 passed |
| 吞掉读面错误渲染 | 5 failed（503×3 / 404 / 重试） | 11 passed |
| 缺字段补 `0` | 1 failed（未登记用例） | 11 passed |

还原核验：源文件与隔离副本 SHA256 均为 `AF4CBD9A5500F31C3EC0D66572CC4B06136101E8A5F989B32FE53EE2E7FCC0AB`；隔离副本与临时 config 已清理。
