// 因子分析读面（UI-B05-FACTOR-HISTORY-READONLY）。
//
// 数据源是 core 的 `GET /api/factor-analytics/*`（`cmd/analysis/handlers_factor_analytics.go`，
// 2026-11-11 B-05 读面）。**刻意只有读方法**：
//   - 老面 `GET /api/factors/:factor_name` 已按 ADR-037 / ADR-041 收回 410，
//     这里一个都不碰；
//   - `POST /api/factor-analytics/compute` 是写面（会落 `factor_returns` /
//     `ic_analysis`），与「已退役、只读」的入口语义冲突，故**不导出**。
//     想启用需走退役状态机，另立单。
import api from './client'

export interface FactorAnalyticsSummary {
  factor_name: string
  observations: number
  start_date: string
  end_date: string
  mean_ic: number
  latest_ic: number
}

export interface FactorAnalyticsListResponse {
  factors: FactorAnalyticsSummary[]
  /** core 声明支持的因子词表（即便库里一条都没有）。 */
  supported: string[]
}

export interface FactorReturnPoint {
  id: number
  factor_name: string
  trade_date: string
  /** 分位（1..5，5 = 因子值最高的一档）。 */
  quintile: number
  avg_return: number
  cumulative_return: number
  top_minus_bot: number
}

export interface FactorICPoint {
  id: number
  factor_name: string
  trade_date: string
  ic: number
  p_value: number
  top_ic: number
}

export interface FactorSeriesResponse<T> {
  factor_name: string
  start_date: string
  end_date: string
  points: T[]
}

export interface FactorWindow {
  /** YYYY-MM-DD；缺省 = core 的默认窗口（90 天）。 */
  start?: string
  end?: string
}

function windowQuery(window?: FactorWindow): string {
  if (!window) return ''
  const params = new URLSearchParams()
  if (window.start) params.set('start', window.start)
  if (window.end) params.set('end', window.end)
  const qs = params.toString()
  return qs ? `?${qs}` : ''
}

export function listFactorAnalytics(): Promise<FactorAnalyticsListResponse> {
  return api.get<FactorAnalyticsListResponse>('/api/factor-analytics/factors')
}

export function getFactorReturns(
  factor: string,
  window?: FactorWindow,
): Promise<FactorSeriesResponse<FactorReturnPoint>> {
  return api.get<FactorSeriesResponse<FactorReturnPoint>>(
    `/api/factor-analytics/factors/${encodeURIComponent(factor)}/returns${windowQuery(window)}`,
  )
}

export function getFactorIC(
  factor: string,
  window?: FactorWindow,
): Promise<FactorSeriesResponse<FactorICPoint>> {
  return api.get<FactorSeriesResponse<FactorICPoint>>(
    `/api/factor-analytics/factors/${encodeURIComponent(factor)}/ic${windowQuery(window)}`,
  )
}
