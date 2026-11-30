import api from './client'

/**
 * run 级监控结论读面（`CORE-V2-P2A-A`）。
 *
 * 契约唯一真相是 core 的 `openapi.yaml`（`GET /api/backtest/{id}/monitor`，2026-11-30
 * 增补）。它是**独立读面**：冻结的 `BacktestResponse` DTO 没有加字段，监控结论只在
 * 这里，所以 UI 不能从报告里推算监控状态。
 *
 * 三态语义（见 core `pkg/backtest/state/monitor_report.go` 的注释）：
 * - `ok`：regime 与 drift 都算出来了，且没触发阈值；
 * - `degraded`：算完了，但结论不利（漂移 / 指标越界）；
 * - `monitor_unavailable`：**没算出来**（组件缺失 / 计算失败 / 样本不足），
 *   不是「健康」，也不是「0 次报警」——界面必须连同 `unavailable` 原因一起显示。
 */
export type MonitorStatus = 'ok' | 'degraded' | 'monitor_unavailable'

/** run 级 regime 分布。`fallbacks` 是检测失败、引擎退回默认值的天数。 */
export interface RegimeSummary {
  observations: number
  /** 检测失败、当天退回默认值（sideways/medium）的天数 */
  fallbacks: number
  trend_counts?: Record<string, number>
  volatility_counts?: Record<string, number>
  dominant_trend?: string
  dominant_volatility?: string
  first_date?: string
  last_date?: string
}

/**
 * 两窗对拍（对照）的结论。
 *
 * `available === false` 表示检测器**没跑成**（未装配 / 报错），此时 `detected`
 * 恒为 false —— 「没测」与「测了没漂移」是两种状态，界面不许把它们混成一个 false。
 */
export interface DriftSummary {
  available: boolean
  detected: boolean
  drift_type?: string
  severity?: string
  statistic: number
  message?: string
}

/** run 级滚动指标（口径与 core 的 monitor 包阈值一致）。 */
export interface PerformanceSummary {
  observations: number
  rolling_sharpe: number
  max_drawdown: number
  win_rate: number
  consecutive_losses: number
}

export interface BacktestMonitor {
  backtest_id: string
  status: MonitorStatus
  computed_at?: string
  regime?: RegimeSummary
  drift?: DriftSummary
  performance?: PerformanceSummary
  /** 非空时 `status` 必为 `monitor_unavailable`，逐项写明是哪一种「没有」 */
  unavailable?: string[]
  /** `monitor_unavailable` 时的机器可读原因（旧版读面只给这一个） */
  reason?: string
  /** 读面补充说明（可选，原样展示，不重写） */
  detail?: string
}

export function getBacktestMonitor(id: string): Promise<BacktestMonitor> {
  return api.get<BacktestMonitor>(`/api/backtest/${encodeURIComponent(id)}/monitor`)
}
