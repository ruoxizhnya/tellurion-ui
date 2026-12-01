# TASKS 归档 — tellurion-ui（2026-12）

> **本文件是 `docs/TASKS.md` 的历史归档，进 git、不删除**。收录范围 = 2026-12-01 起收口（✅）的 v2.0 门禁增量任务：原文、逐条判定、验收与破坏验证一并搬入；活跃台账只留指针。

> **检索方式**：按任务 ID `grep -n "<ID>" docs/archive/tasks-archive-2026-12.md`；按 commit `grep -n "<sha>" docs/archive/tasks-archive-2026-12.md`。

## 检索索引

| ID | 标题 | 收口日期 | commit / 正文所记哈希 | 证据链接 |
|---|---|---|---|---|
| UI-V2-P1D-V1-BASELINE-STATE | V1 基线冻结状态只读面板（三态显式） | 2026-12-01 | 见正文 | [原文](#UI-V2-P1D-V1-BASELINE-STATE) |
| UI-V2-EXECUTION-RISK-CHAIN | 纸面下单呈现 `risk_chain`（总体结论独立成条 + 逐门三态） | 2026-12-01 | `e770086` | [原文](#UI-V2-EXECUTION-RISK-CHAIN) |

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

## UI-V2-EXECUTION-RISK-CHAIN · 纸面下单呈现 `risk_chain`（总体结论独立成条 + 逐门三态）　✅ 收口（2026-12-01）

> 档 5（v2 门禁 / 契约一致性）· 来源：core `POST /api/execution/orders` 的 201 新增 `risk_chain`（ADR-046 修订 2026-12-01）· 依赖：`tellurion:cmd/analysis/handlers_execution.go`（`riskChainReport` / `createOrderResponse`）、`tellurion:pkg/risk/gate_order.go`（`GateAssessment` / `ChainVerdict` / `GateStatus`）、`tellurion:docs/design/adr-046-amendment-gate-order.md` §5/§8

### ① 目标

把 core 刚落地的一条写响应契约接到界面上：`POST /api/execution/orders` 的 201 带 `risk_chain`（整链总体结论 + 逐道闸门结论 + 顺序身份）。三条底线：`not_evaluated` 不能画成通过或拒绝；总体结论必须显眼到一眼能看见；读不到的字段写「读不到」，不补默认值、不从 `gates` 反推结论。

### ② 上下文（实测 2026-12-01）

- **契约形状（订正 2026-12-01）**：施工当时只能读 core 实现（`risk_chain` = `preset` / `verdict` / `summary` / `gate_order_version` / `gate_order_hash` / `evaluated` / `not_evaluated` / `gates[]`；`gates[]` 元素 = `gate` / `class` / `position` / `status` / `reason?`；`verdict ∈ {adjudicated, rejected, not_adjudicated}`，`status ∈ {pass, reject, not_evaluated}`；`risk_chain` 是 `omitempty`，422 业务拒绝体也带同形状块）。**同日 core `ba5e94c` 已把该块收录进 `openapi.yaml`（`RiskChainReport` / `GateAssessment` / `CreateOrderResponse`，201 已改指它），故形状以 openapi 为唯一真相**；本仓逐字段复核 `web/src/api/execution.ts` 与 openapi 无差异。
- **UI 此前零消费**：`web/src` 检索 `risk_chain` 无命中；`createOrder()` 的返回类型是 `OrderResult`，把新字段直接抹掉了。
- **UI 此前没有下单入口**：`/paper-trading` 是只读四块 + 紧急平仓；`createOrder` 只有 API 层。落点依据 = `docs/design/stitch_quantlab_ux_redesign/ANNOTATIONS.md` §11 在 `/execution` 屏把「下单」标 ✅（设计里已有的落点，不是临时加的入口），同时该屏目标形态仍是「纸交易观测台，不是交易员终端」。

### ③ 要求（用户口径，原文要点）

1. 总体结论（如「本次订单未经任何风控闸门裁决」）要显眼到不会被当成风控已通过，不能只做成明细里的一行；
2. `not_evaluated` 有自己的一档样式 —— 既不是绿也不是红，也**不许用中性灰**糊过去让人以为「没问题」；
3. 下单那块要让人在**提交前**就知道这条路径当前没有风控在判，而不是提交完才在结果里看到；
4. `risk_chain` 缺席、`verdict` 缺失都写「读不到」，不许从 `gates` 反推一个结论；
5. `openapi.yaml` 未同步要记进 `api-schema.md` 并写清形状来源，同时**另立一条给 core 的缺口**（openapi 只许有一条真相）；
6. 判据要能红：把任一门渲染成通过、或把总体结论藏在明细里，测试必须失败。

### ④ 约束与非目标

不新增路由 / 页面 / 侧栏项（只在既有 `/paper-trading` 页加一块，符合 §11 的 ✅ 落点）；不碰 `tellurion` 仓；不复制 openapi；不在前端计算 `verdict` / `evaluated` / `not_evaluated`；不把 `not_evaluated` 折成布尔或「x/6 通过」。**未覆盖腿**：422 拒绝响应的 `risk_chain` 不渲染（openapi 已登记该块，但手工单在 `CheckOrder` 层就被拒、链路拒绝今天不可达，属已知偏差）；e2e 未实跑（无栈），不计通过。

### ⑤ 验收（可机械执行）

- `npm test` **75 文件 / 851 例全绿**（新增 `RiskChainPanel.test.ts` 12 例、`ManualOrderPanel.test.ts` 5 例，`PaperTrading.test.ts` 6 → 8 例）。
- `npm run typecheck` EXIT=0；`npm run lint` **0 error**（2016 warnings 为既有风格提示）；`npm run build` EXIT=0（`✓ built in 7.59s`）。
- `npm run test:coverage` EXIT=0：全量 statements **73.32** / branches **63.61** / functions **70** / lines **74.17**（门槛 63 / 49 / 59 / 64）。两个新组件不在 `vitest.config.ts` 的 coverage include（既有策略：`components/backtest/**` 之外由 e2e 承担），行为由 17 例组件用例覆盖。
- 破坏验证（隔离副本 `web/.mut-risk`，`--root .mut-risk` 跑 `src/components/paper`，基线 3 文件 / 17 例绿）：
  - ① `GATE_STATUS_VIEW.not_evaluated` 改成 `{ label: '通过', key: 'pass' }` ⇒ **2 文件红**（`expected '通过' to be '未评估'`，另 `expected +0 to be 6`）；
  - ② 删掉独立的总体结论条、把 `summary` 塞成明细表里一行 ⇒ **2 文件红**（`expected false to be true`：结论条不存在）。
  - 删副本后共享树零改动（`git status` 只列本次文件）。

### ⑥ 边界

`verdict` / `summary` 的派生口径、适用集与顺序身份（version + hash）归 core `pkg/risk`；UI 只做呈现与「读不到」的表达。核对 422 拒绝链的呈现能力需要 core 让手工单真正走到闸门链（P0 `CORE-V2-W5-V42-MANUAL-ORDER-SOURCES`），届时另立单。

### 落地

- `web/src/api/execution.ts`：新增 `ChainVerdict` / `GateStatus` / `GateName` / `GateClass` / `OrderSource` / `GateAssessment` / `RiskChainReport` 与 `CreateOrderResponse`；`createOrder()` 返回类型改为 `CreateOrderResponse`（**代码里不补默认值**，字段原样透传）。
- 新增 `web/src/components/paper/RiskChainPanel.vue`（纯展示）：
  - 总体结论条 `risk-chain-verdict` 排在最前、独立容器；`not_adjudicated` 用琥珀左边框 + 独立标签「未经任何风控闸门裁决」，`summary` 原样来自 core；
  - `verdict` 缺失 / 未知 ⇒ 标签与 `summary` 均写「读不到」，**即使六门全是 pass 也不反推**；
  - 明细表逐门状态：`pass` 绿 / `reject` 红 / `not_evaluated` **琥珀虚线芯片（非绿非红非中性灰）** / 未知值写「读不到」；`reason` 缺席时 reject、not_evaluated 写「读不到」，`pass` 写「—」；
  - 身份与计数：`preset` / 顺序版本 / 顺序哈希 / `evaluated` / `not_evaluated`，缺失写「读不到」，`0` 保留为 0；
  - `risk_chain` 缺席 ⇒ 只画「读不到」+ 明确「不等于没有闸门、也不等于全部通过」，不画空表；`gates` 缺席与 `gates: []` 分开表达。
- 新增 `web/src/components/paper/ManualOrderPanel.vue`：提交**前**的琥珀提示（依据 core 现行口径：手工单适用集为空、六道门都会是「未评估」、点名 P0 前置单），极简表单（标的 / 方向 / 类型 / 数量 / 价格），提交后把 `risk_chain ?? null` 交给面板；失败显示后端原话（403 = 角色不足），写请求不自动重试。
- `web/src/pages/PaperTrading.vue`：网格下方、紧急平仓上方挂载下单块（`@submitted="loadAll"`），文案限定「纸面 / Mock」。

### 取证

```
npx vitest run src/components/paper src/pages/PaperTrading.test.ts
Test Files  4 passed (4)
     Tests  25 passed (25)

npm test              → Test Files 75 passed (75) / Tests 851 passed (851)
npm run typecheck     → EXIT=0
npm run lint          → 0 errors (2016 warnings, 既有风格提示)
npm run build         → EXIT=0（✓ built in 7.59s）
npm run test:coverage → EXIT=0
All files             | 73.32 | 63.61 | 70 | 74.17
```

### 跨仓缺口（已由 core 收口，2026-12-01）

施工当时拟立的缺口卡 `CORE-XREPO-RISK-CHAIN-OPENAPI`（openapi 未收录 `risk_chain`）**同日撤销**：core `ba5e94c`（当前 HEAD `cdc76ef` 已包含）把该块收录进 `docs/openapi.yaml` —— `CreateOrderResponse`（`allOf: OrderResult + { risk_chain?: RiskChainReport }`，201 已改指它）、`RiskChainReport`（8 个 required：`preset` / `verdict` / `summary` / `gate_order_version` / `gate_order_hash` / `evaluated` / `not_evaluated` / `gates`；两组枚举；`gate_order_hash` 带 `^[0-9a-f]{64}$`）、`GateAssessment`（required `gate` / `class` / `position` / `status`，`reason` 可选），422 拒绝体也登记了该块。

复核结论：本仓 `RiskChainReport` / `GateAssessment` / `CreateOrderResponse` 与 openapi **逐字段一致，无差异**，因此不另立差异单、不改代码；`api-schema.md` 的措辞已改为「形状以 openapi 为唯一真相」。唯一仍未覆盖的是**呈现面**：422 拒绝体里的 `risk_chain` 本仓不渲染（手工单在 `CheckOrder` 层即被拒、链路拒绝今天不可达，见 ④ 未覆盖腿）。

