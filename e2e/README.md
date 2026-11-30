# e2e（Playwright）

真实后端端到端套件。少数用例显式标注 mock（见用例头部说明），其余打真 API。

## 起栈（标准姿势：full + orchestration-worker + 抬高限流）

标准姿势是**一个 compose、两个 profile**（不再有单独的 e2e 覆盖层文件——
原 `docker-compose.e2e.yml` 已并入基础 `docker-compose.yml`，其内容只剩
`RATE_LIMIT_PER_MINUTE` 覆盖，现在用环境变量传）：

- `full`：analysis :8085 / data :8081 / risk :8089 / strategy :8090 /
  analytics :8087 / orchestration :8088；
- `orchestration-worker`：异步回测的执行侧（无监听端口）。**缺了它
  `POST /api/backtest` 会一直停在 pending**，看起来像「异步模式坏了」，
  实际是栈少了一条腿；
- `ORCHESTRATION_URL`：analysis 容器内视角 `http://orchestration:8088`；
  不设它 analysis 走本地旧路径，异步用例对不上；
- `DATABASE_NAME`：e2e 用**专用库**（如 `tellurion_e2e`），与主库隔离；
  库要先建好，schema 由 data-service 启动时自建；
- `RATE_LIMIT_PER_MINUTE=100000`：限流桶是**全进程、按 ClientIP 共享**的
  （默认 100 req/min），整套 playwright 从 `127.0.0.1` 一个 IP 出量必然越界，
  红的是 429 而不是产品缺陷。**这是环境姿势，不是放宽断言**。

```bash
# core 仓根目录（docker-compose.yml 所在层）——可直接复制
# 1) 专用库（只第一次需要）
psql -h localhost -U postgres -c 'CREATE DATABASE tellurion_e2e'

# 2) 起栈（bash / macOS / Linux）
DATABASE_NAME=tellurion_e2e \
RATE_LIMIT_PER_MINUTE=100000 \
ORCHESTRATION_URL=http://orchestration:8088 \
docker compose --profile full --profile orchestration-worker up -d --build

# 3) 装载确定性行情夹具（真实 Tushare 同步结果入仓，不耗配额）
#    头注释写明同步日期、标的、区间、行数；可重复执行（先按范围 DELETE）
docker run --rm -i -v "$PWD/e2e/fixtures:/fx:ro" -e PGPASSWORD=postgres postgres:16-alpine \
  psql -h host.docker.internal -U postgres -d tellurion_e2e -v ON_ERROR_STOP=1 -f /fx/market_e2e.sql
```

夹具内容：`600519.SH` / `600000.SH` / `600036.SH` 的日线 531 行
（2023-10-09 .. 2024-06-28）、三只票的 `market.stocks`、SSE 交易日历 297 行
（2023-10-09 .. 2024-07-31）。

日历比行情多出一个月是**刻意的**：日历是参考表，生产部署里它覆盖到同步日之后。
core 的 `verifyCalendarCoverage` 会向 `end_date` 之后探 30 个自然日判断覆盖边界，
日历若停在行情末日，`end_date` 落在这个窗口里的回测会被误判成「日历没同步」而 409
（F3，2026-11-13）。补日历而不是改用例日期——后者等于把假约束写进用例。
真实链路仍有一条 opt-in 测试（`tellurion-data`：
`TUSHARE_ONLINE=1 go test ./internal/transport/tushare -run TestLive`），
**不设为 CI 必过**。

```powershell
# Windows PowerShell 等价写法
$env:DATABASE_NAME='tellurion_e2e'
$env:RATE_LIMIT_PER_MINUTE='100000'
$env:ORCHESTRATION_URL='http://orchestration:8088'
docker compose --profile full --profile orchestration-worker up -d --build
```

恢复默认（主库 / 100 req/min / 无 worker）只需不带这些变量重起：

```bash
docker compose --profile full up -d --force-recreate --no-deps analysis-service data-service
```

跑前自检：连打 110 次 `GET /api/strategies` 应**全 200**（默认 100 时从第 101 次
开始 429）；`GET /api/sync/workers` 应 200 且 `is_running=true`（验证 data 的
worker 与自省面都在）；`GET /api/backtest/{id}` 对刚提交的作业应能在 30s 内
到 `succeeded`（验证 orchestration-worker 在线）。

前端：`cd web && npm run dev` → :5173（e2e 默认直连 :8085/:8081，不依赖 :5173）。

## ai-service 的缺席语义

标准姿势的 full profile 也不含 `cmd/ai`（:8086，另一个可选镜像）。核心网关对 `/api/copilot/*`
整族做纯反代，ai-service 不在时 **fail-closed 成 503**（不是 404/500）。
相关用例显式接受 503 —— 这不等于端点存在性不可测：`save` 端点确实删除由
core 单测钉住（`core:cmd/analysis/handlers_copilot_test.go`）。

## 跑

```bash
npm ci
npx playwright test            # 退出码 0 才算过
npm test                       # 同上
```

判据是 playwright 自己的退出码：**不要**用 `| tail` 之类的管道，那会把退出码
换掉（历史踩过两次，见 `docs/TASKS.md` AUD-61）。

已知红一律以 `test.fixme("<单号>: …")` 显式登记（必须带单号，登记表在各单正文）。
消红顺序是**先对齐选择器/期望，再删 fixme 与登记行**；禁止放宽断言、
禁止把红改成裸 `skip`。选择器优先 `data-testid`，不靠文案/DOM 位置（重构即碎）。
当前存量：**0**（AUD-61 已于 2026-11-10 收口，见 `docs/archive/`）。

## 在隔离栈 + 专用库（`tellurion_e2e`）上跑 —— data-sync 套件的**标准姿势**

> 2026-11-30 起这是 data-sync 四件套（`data-sync.spec.ts` / `data-sync-error.spec.ts` /
> `data-sync-schedule.spec.ts`）的**唯一可判据姿势**（`UI-E2E-SYNC-ISOLATION` 收口）。
> 理由与实测见本节末尾「为什么必须是专用库」。

隔离栈（`tellurion/deploy/compose/isolated-test.override.yml`）默认落在 `tellurion` 库；该库
积了历史同步数据，`data-sync` 的两条会撞主键冲突
（`row exists with different content for the same primary key: point[0] 600000.SH ohlcv_daily`）——
这是数据积污，不是代码缺陷。要稳定跑，用专用库；**仓内 compose 不改**，
用仓外临时覆盖（`%TEMP%\tellurion-e2e-db.yml`）：

```powershell
# 1) 在隔离 pg 容器里建专用库（已存在会报 duplicate database，无害）
docker exec tellurion-next-pg-1 psql -U postgres -c "CREATE DATABASE tellurion_e2e"

# 2) 写仓外临时覆盖 %TEMP%\tellurion-e2e-db.yml（内容见下），然后带上它起栈
$env:RATE_LIMIT_PER_MINUTE='100000'; $env:ORCHESTRATION_URL='http://orchestration:8088'
# 2a) 先单独起 analysis-service 让 core 迁移跑完（容器腿的并发迁移已由 core
#     8e6bdec 的 advisory lock 兜住，这里保留顺序只为缩短 `--wait` 的等待）
docker compose -p tellurion-next -f docker-compose.yml -f deploy/compose/isolated-test.override.yml -f "$env:TEMP\tellurion-e2e-db.yml" --profile full --profile orchestration-worker up -d --no-deps analysis-service
# 2b) 再起其余
docker compose -p tellurion-next -f docker-compose.yml -f deploy/compose/isolated-test.override.yml -f "$env:TEMP\tellurion-e2e-db.yml" --profile full --profile orchestration-worker up -d --wait

# 3) 干净库上跑
npx playwright test tests/data-sync.spec.ts tests/data-sync-error.spec.ts tests/data-sync-schedule.spec.ts

# 4) 收工还原到共享库（用原两条 -f，不再带临时覆盖）
docker compose -p tellurion-next -f docker-compose.yml -f deploy/compose/isolated-test.override.yml --profile full --profile orchestration-worker up -d --wait
```

临时覆盖只改库名/DSN，其余继承隔离层与根 compose：

```yaml
services:
  ai-service:
    ports: !reset []
    environment:
      DATABASE_DATABASE: tellurion_e2e
  analysis-service:
    environment:
      DATABASE_DATABASE: tellurion_e2e
  worker:
    environment:
      DATABASE_DATABASE: tellurion_e2e
  data-service:
    environment:
      DATABASE_URL: postgres://postgres:postgres@pg:5432/tellurion_e2e?sslmode=disable
  risk:
    environment:
      RISK_DATABASE_URL: postgres://postgres:postgres@pg:5432/tellurion_e2e?sslmode=disable
  strategy:
    environment:
      STRATEGY_DATABASE_URL: postgres://postgres:postgres@pg:5432/tellurion_e2e?sslmode=disable
  analytics:
    environment:
      ANALYTICS_DATABASE_DSN: postgres://postgres:postgres@pg:5432/tellurion_e2e?sslmode=disable
  orchestration:
    environment:
      ORCHESTRATION_DSN: postgres://postgres:postgres@pg:5432/tellurion_e2e?sslmode=disable
```

注意：干净库没有行情/策略夹具，跑 `backtest-engine` / `review-desk` 这类用例前要先补种子
（回测、血缘、审阅台都需要真实 run）；`data-sync` 自己会同步数据，是唯一能在空库上跑绿的一组。

### 为什么必须是专用库（`UI-E2E-SYNC-ISOLATION` 的结论）

data-service 的同步 worker 是**单进程串行 + 全局 FIFO 队列**：`ClaimJob`
（`tellurion-data:internal/sync/pg_store.go`）按 `created_at` 取最早一条 pending，
一条全市场 `ohlcv_daily` 实测 14m15s / 577,548 行。窄 scope 只能把**单条作业**做小，
改不了「前面的全市场作业还没跑完」这件事——所以隔离必须发生在**队列**这一层。

四条候选与取舍：

| 方案 | 结论 |
|---|---|
| e2e 侧窄 scope（已有）+ 清理遗留 | **采纳（辅助）**：窄 scope 保留；`afterAll` 取消本套件遗留的 pending，`beforeAll` 断言 worker 在跑 |
| **专用库 = 专用队列** | **采纳（主方案）**：套件跑在 `tellurion_e2e`，与共享栈的全市场积压不是同一个队列 |
| data 侧加 `lane`/`priority`/worker 并发度 | **不采纳**：`lane`/`priority` 要为测试给生产契约面加字段（本单边界明写「data 侧配合项另报」）；单纯提并发度治不了 FIFO 积压（多出的 worker 也会先领走积压里的第二条全市场作业） |
| 放宽 30s 上限 / 加 sleep | **禁止**：那是把「排队等候」伪装成「慢慢会过」 |

**取证（2026-11-30，同一镜像、同一用例、同一栈，只换库名）**：

- 专用库 `tellurion_e2e`：**23 passed / 28.1s**（三份 spec 全绿）；
- 还原共享库 `tellurion`（积污）：**21 passed / 2 failed / 50.1s**，两条红正是
  `API: Create sync job → Execute → Complete → Verify` 与 `SSE: Real-time progress updates`，
  后端证据 `store: row exists with different content for the same primary key: point[0] 600000.SH ohlcv_daily`。

**残留边界（如实登记，不掩盖）**：如果**专用库里本身**被塞进一条全市场作业，
本套件仍会排队等它——那时红是「环境条件」，`helpers/syncQueue.ts` 的
`expectJobTerminal` 会把 `pending/running` 条数、最老 pending 等待秒数与全市场级作业 id
写进失败消息，一眼可分「排队」与「作业真失败」。不要把这种红当 UI 缺陷。
