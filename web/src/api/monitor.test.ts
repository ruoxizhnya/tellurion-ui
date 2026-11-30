// monitor.test.ts — 只钉 URL 形状。字段语义归 core（openapi getBacktestMonitor），
// UI 只消费、不改口径。

import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from './client'
import { getBacktestMonitor } from './monitor'

vi.mock('./client', () => ({
  default: { get: vi.fn() },
}))

beforeEach(() => {
  vi.clearAllMocks()
})

describe('run monitor 读面', () => {
  it('GET /api/backtest/{id}/monitor，id 走 encodeURIComponent', async () => {
    vi.mocked(api.get).mockResolvedValue({ backtest_id: 'bt-1', status: 'ok' })
    await getBacktestMonitor('bt/1')
    expect(api.get).toHaveBeenCalledWith('/api/backtest/bt%2F1/monitor')
  })
})
