// provenance.test.ts — 只钉一件事：这条读面的 URL 形状。
// 字段语义归 core（openapi BacktestProvenance），UI 只消费、不改口径。

import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from './client'
import { getRunProvenance } from './provenance'

vi.mock('./client', () => ({
  default: { get: vi.fn() },
}))

beforeEach(() => {
  vi.clearAllMocks()
})

describe('run provenance 读面', () => {
  it('GET /api/backtest/{id}/provenance，id 走 encodeURIComponent', async () => {
    vi.mocked(api.get).mockResolvedValue({ run_id: 'bt-1' })
    await getRunProvenance('bt/1')
    expect(api.get).toHaveBeenCalledWith('/api/backtest/bt%2F1/provenance')
  })
})
