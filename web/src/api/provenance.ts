import api from './client'

/**
 * run 血缘读面（X0 三 hash）。
 *
 * 契约唯一真相是 core 的 `openapi.yaml`（`BacktestProvenance`，15 个键，可空列
 * 显式出 `null` 而不是省略键）。本仓**不复制** openapi（ADR-0001），这里只写
 * 消费侧需要的形状；字段改名/增删由 core 先改契约，UI 跟随。
 *
 * 三 hash 是 `run_spec_hash` / `dataset_snapshot_hash` / `risk_rules_hash` ——
 * 账本里写的 `result_hash` 在读面上不存在，按实际契约取 `risk_rules_hash`。
 */
export interface RunProvenance {
  run_id: string
  /** 冻结的 RunSpec 身份 */
  run_spec_hash: string
  /** 数据集身份（票池 + 区间 + 频率 + 复权口径都编码在这个 hash 里，不单列） */
  dataset_snapshot_hash: string
  /** 风控规则快照；空串 = 未配置（契约明说不是 null） */
  risk_rules_hash: string
  /** 策略引用（id@version） */
  strategy_ref: string
  /** core 读面恒 null：留痕表没有 URI 列 */
  artifact_uri: string | null
  /** 无独立字节码（内置 Go 策略）时为 null */
  artifact_hash: string | null
  /** 版本身份不可得时为 null */
  version_hash: string | null
  params_hash: string
  /** RNG seed；0 是真实种子，不是"没有" */
  seed: number | null
  kernel: string
  engine_version: string
  fill_timing: string
  /** K9 结论三值；非终态为 null */
  result_status: 'completed' | 'invalid' | 'failed' | null
  created_at: string | null
  /**
   * 数据版本（供应商批次 / 表水位，形如 `1d:2025-12-31+n=9780`）。
   *
   * 读面今天**还没有**这一列（core `CORE-V2-P1A-DATA-VERSION-WIRING` 未落地），
   * 所以这里允许缺席：缺席 = 「未登记」，不是「版本为空」。core 也只有把
   * 数据版本填进 `dataset_snapshot_hash` 之后这条才有可展示的值。
   */
  data_version?: string | null
}

export function getRunProvenance(id: string): Promise<RunProvenance> {
  return api.get<RunProvenance>(`/api/backtest/${encodeURIComponent(id)}/provenance`)
}
