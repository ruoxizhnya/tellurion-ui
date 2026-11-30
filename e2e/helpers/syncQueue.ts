/**
 * data-sync 套件的**队列自省与作业清理**helper（UI-E2E-SYNC-ISOLATION）。
 *
 * 为什么需要它：data-service 的同步 worker 是「单进程串行 + 全局 FIFO 队列」
 * （`internal/sync/pg_store.go` 的 `ClaimJob` 按 `created_at` 取一条），
 * 一条全市场 `ohlcv_daily` 作业实测要 14 分钟以上。套件里那些「单标的 + 三个月」
 * 的窄作业只要排在它后面，30s 上限内必然等不到终态——红的是环境，不是产品。
 *
 * 本文件只做三件事，**不碰产品代码、不放宽断言**：
 *   1. `assertSyncWorkerRunning`：开跑前确认本栈的同步 worker 在跑（否则 30s
 *      超时会被误读成"前端造不出作业"）；
 *   2. `expectJobTerminal`：轮询终态，失败时把**队列实况**写进错误消息——
 *      让"排队等候"与"作业真失败"一眼可分；
 *   3. `cancelLeftoverPending`：`afterAll` 取消本套件自己留下的 pending，
 *      不给下一次运行留垃圾。
 *
 * 队列级隔离本身靠**专用库/专用栈**（`e2e/README.md`「在隔离栈 + 专用库上跑」）：
 * 套件跑在 `tellurion_e2e` 上时，它与共享栈的全市场积压**不是同一个队列**。
 */

import { APIRequestContext, APIResponse } from '@playwright/test';
import { postJsonWithBackoff } from './api';

/** 终态字面值（data `docs/api-schema.md` §4：不是 completed）。 */
const TERMINAL = new Set(['succeeded', 'failed', 'cancelled']);

export type QueueSnapshot = {
  /** 列表接口返回的作业总数（上限 200/页，本文件只取第一页）。 */
  total: number;
  pending: number;
  running: number;
  /** 最老一条 pending 的已等待秒数；没有 pending 时为 null。 */
  oldestPendingAgeSec: number | null;
  /** pending/running 里"全市场级"作业的条数与摘要。 */
  bulkQueued: string[];
};

/**
 * 判定"全市场级"作业的口径：`ohlcv_daily` 且未点名标的（空 `symbols` =
 * 默认票池）或一次点名 ≥ 100 只。与 2026-11-13 观察到的那 7 条一致
 * （`symbols=423~500`），单标的窄作业不算。
 */
function isBulkJob(job: any): boolean {
  if (job?.job_type !== 'ohlcv_daily') return false;
  const symbols = job?.params?.symbols;
  if (!Array.isArray(symbols) || symbols.length === 0) return true;
  return symbols.length >= 100;
}

/** 读一次队列实况（走 analysis 网关，与产品前端同一条读面）。 */
export async function queueSnapshot(ctx: APIRequestContext): Promise<QueueSnapshot> {
  const res = await ctx.get('/api/sync/jobs?limit=200');
  if (!res.ok()) {
    throw new Error(`读取同步队列失败：GET /api/sync/jobs → ${res.status()} ${await res.text()}`);
  }
  const body = await res.json();
  const jobs: any[] = Array.isArray(body.jobs) ? body.jobs : [];
  const pendingJobs = jobs.filter(j => j.status === 'pending');
  const runningJobs = jobs.filter(j => j.status === 'running');
  const now = Date.now();
  const oldest = pendingJobs
    .map(j => Date.parse(j.created_at))
    .filter(t => Number.isFinite(t))
    .sort((a, b) => a - b)[0];

  return {
    total: jobs.length,
    pending: pendingJobs.length,
    running: runningJobs.length,
    oldestPendingAgeSec: oldest === undefined ? null : Math.round((now - oldest) / 1000),
    bulkQueued: [...pendingJobs, ...runningJobs].filter(isBulkJob).map(j => `${j.id}(${j.status})`),
  };
}

/** 把队列实况压成一行，供断言消息与超时诊断使用。 */
export function describeQueue(s: QueueSnapshot): string {
  const bulk = s.bulkQueued.length ? `，其中全市场级 ${s.bulkQueued.join(',')}` : '';
  const oldest = s.oldestPendingAgeSec === null ? '' : `，最老 pending 已等 ${s.oldestPendingAgeSec}s`;
  return `队列 pending=${s.pending} running=${s.running}${oldest}${bulk}`;
}

/**
 * 开跑前的环境闸：worker 必须在跑，且（若在共享栈上跑）把积压实况打出来。
 *
 * **不**因为积压而失败——积压是环境条件，不是本套件的判据；但积压时套件的
 * 窄作业可能排队，消息里必须带上实况，否则红会指向错误的仓库。
 */
export async function assertSyncWorkerRunning(ctx: APIRequestContext): Promise<QueueSnapshot> {
  const res = await ctx.get('/api/sync/workers');
  if (!res.ok()) {
    throw new Error(
      `读取同步 worker 自省面失败：GET /api/sync/workers → ${res.status()}。` +
        `data-service 未接线或网关未反代时，data-sync 套件无法判定任何终态。`
    );
  }
  const body = await res.json();
  if (!body.is_running || !Array.isArray(body.worker_ids) || body.worker_ids.length === 0) {
    throw new Error(
      `同步 worker 未运行（is_running=${body.is_running}, worker_ids=${JSON.stringify(body.worker_ids)}）。` +
        `作业会永远停在 pending；起栈请按 e2e/README.md 带上 data-service。`
    );
  }
  return queueSnapshot(ctx);
}

/**
 * 建一个作业并返回响应；202 时把 id 记进 `sink`，供 `afterAll` 清理。
 *
 * 用 `postJsonWithBackoff` 而不是裸 post：限流桶是全进程共享的，429 是环境
 * 噪声而不是「造不出作业」。
 */
export async function createSyncJob(
  ctx: APIRequestContext,
  payload: unknown,
  sink?: string[]
): Promise<APIResponse> {
  const res = await postJsonWithBackoff(ctx, '/api/sync/jobs', payload);
  if (sink && res.status() === 202) {
    const body = await res.json();
    if (typeof body?.id === 'string') sink.push(body.id);
  }
  return res;
}

/**
 * 轮询作业到终态；超时用**队列实况**报错。
 *
 * 保留调用方自己的 30s 上限：换更长的上限是把"排队等候"伪装成"最终会过"，
 * 本套件要的是「一眼看出为什么没到终态」。
 */
export async function expectJobTerminal(
  ctx: APIRequestContext,
  jobId: string,
  opts: { timeoutMs?: number; within?: string } = {}
): Promise<any> {
  const timeoutMs = opts.timeoutMs ?? 30000;
  const deadline = Date.now() + timeoutMs;
  let last: any = null;
  while (Date.now() < deadline) {
    const res = await ctx.get(`/api/sync/jobs/${jobId}`);
    if (res.ok()) {
      last = await res.json();
      if (TERMINAL.has(last.status)) return last;
    }
    await new Promise(r => setTimeout(r, 1000));
  }
  const snapshot = await queueSnapshot(ctx);
  throw new Error(
    `作业 ${jobId}（${opts.within ?? '未命名'}）未在 ${timeoutMs / 1000}s 内到达终态：` +
      `末次 status=${last?.status ?? 'unreadable'}。${describeQueue(snapshot)}。` +
      `若队列里有全市场级作业在前，按 e2e/README.md 换专用库跑，不要把排队等候当产品缺陷。`
  );
}

/** 等到满足谓词（用于 retry_count 这类带附加条件的终态断言）。 */
export async function pollJob(
  ctx: APIRequestContext,
  jobId: string,
  predicate: (job: any) => boolean,
  timeoutMs = 30000
): Promise<any | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await ctx.get(`/api/sync/jobs/${jobId}`);
    if (res.ok()) {
      const body = await res.json();
      if (predicate(body)) return body;
    }
    await new Promise(r => setTimeout(r, 1000));
  }
  return null;
}

/**
 * 取消本套件留下的 pending 作业；返回仍未取消的 id。
 *
 * 只取消 `pending`：running 的取消是 409 `job_not_cancellable`（既定语义），
 * 强行改写状态会让仍在跑的 goroutine 结束时覆盖终态。running 的作业会自己
 * 跑完，不留在队列里。
 */
export async function cancelLeftoverPending(
  ctx: APIRequestContext,
  jobIds: string[]
): Promise<string[]> {
  const stillPending: string[] = [];
  for (const id of jobIds) {
    const res = await ctx.get(`/api/sync/jobs/${id}`);
    if (!res.ok()) continue; // 404 = 已被清理，不算遗留
    const body = await res.json();
    if (body.status !== 'pending') continue;
    const cancelled = await ctx.post(`/api/sync/jobs/${id}/cancel`);
    // 200 = 已取消；409 = 在这一瞬间被 worker 领走（race），不是失败
    if (cancelled.status() !== 200 && cancelled.status() !== 409) {
      stillPending.push(id);
    }
  }
  return stillPending;
}
