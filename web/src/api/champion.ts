// V1 基线冻结状态读面（core `GET /api/champion/freeze`，I-V44.P6）。
//
// 契约唯一真相是 core 的 `openapi.yaml`（`getChampionFreezeState`）。本模块
// **只读**：冻结 / 解冻是受控写操作，UI 不提供入口，也不从别处推算冻结状态。
//
// 三态语义（读面形状即语义，不能折叠）：
//   - 200 + `frozen: true`  = 日志判定已冻结；
//   - 200 + `frozen: false` = 日志判定未冻结（不是「门禁通过」）；
//   - 503 + `code`          = 读不到状态（链断 / 日志不可读 / 不自洽），
//                             **不得**当成「未冻结」——「不知道」不是「安全」。
import api from './client'

export interface ChampionFreezeEvent {
  /** `freeze` / `unfreeze`；未知值原样展示。 */
  kind: string
  strategy_id?: string
  identity_hash?: string
  actor?: string
  reason?: string
  reference?: string
  at?: string
}

export interface ChampionFreezeState {
  frozen: boolean
  strategy_id?: string
  identity_hash?: string
  since?: string
  actor?: string
  reason?: string
  reference?: string
  unfrozen_at?: string
  unfrozen_actor?: string
  unfreeze_reference?: string
  explain?: string
  events?: ChampionFreezeEvent[]
}

export function getChampionFreezeState(): Promise<ChampionFreezeState> {
  return api.get<ChampionFreezeState>('/api/champion/freeze')
}
