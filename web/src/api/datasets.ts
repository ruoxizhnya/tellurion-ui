import api from './client'

/**
 * 数据集快照只读读面（`CORE-V2-DATASET-SNAPSHOT-READ`）。
 *
 * 契约唯一真相是 core 的 `openapi.yaml`（`GET /api/datasets/{hash}`，
 * `DatasetSnapshot`）。它是 data `GET /datasets/{hash}` 的只读反代，`fallback` /
 * `fallback_from` 的语义归 data，`fallback_state` 是 core 派生的**显式三态**。
 *
 * 三态互斥，且都不由「字段缺省」推断：
 * - `none`：没有回退（上游显式 `fallback: false`）；
 * - `previous`：回退到同口径的上一快照，来源见 `fallback_from`；
 * - `source_uncovered`：确实回退了，但上游没有给出 `fallback_from`。
 *   **不是**「没有回退」——界面不得把它渲染成无回退，也不得替它编来源。
 *
 * 上游 200 却没有显式 `fallback` 时，core 回 `502 dataset_snapshot_contract_invalid`
 * （不用零值冒充「没有回退」），消费方必须把它显示成「快照契约不合法」。
 */
export type FallbackState = 'none' | 'previous' | 'source_uncovered'

/** 快照身份元数据（data 原样回显；字段集归 data，这里只写 UI 会读的那几个） */
export interface DatasetMetadata {
  universe?: string[]
  universe_hash?: string
  window_start?: string
  window_end?: string
  frequency?: string
  data_version?: string
  calendar_hash?: string
  adjustment_basis?: string
  as_of?: string
  [key: string]: unknown
}

export interface DatasetSnapshot {
  /** 实际返回的快照 hash；回退时是**上一份**快照的 hash，不是请求的 hash */
  hash: string
  metadata?: DatasetMetadata
  /** symbol → OHLCV 序列（窗口内缺数据的 symbol 直接缺席，不补零） */
  bars?: Record<string, unknown[]>
  digest?: string
  /** data 原字段：`true` = 本次服务的是上一快照 */
  fallback: boolean
  /** 被回退掉的**请求** hash；仅 `fallback=true` 且来源已登记时出现 */
  fallback_from?: string
  fallback_state: FallbackState
}

export function getDatasetSnapshot(hash: string): Promise<DatasetSnapshot> {
  return api.get<DatasetSnapshot>(`/api/datasets/${encodeURIComponent(hash)}`)
}
