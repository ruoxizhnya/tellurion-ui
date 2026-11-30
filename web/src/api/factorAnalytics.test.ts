// 因子分析读面客户端（UI-B05-FACTOR-HISTORY-READONLY）。
//
// 这里钉两件事：
//   1. 路径与查询参数形状对齐 core 的 `/api/factor-analytics/*`（`start` / `end`，YYYY-MM-DD）；
//   2. **只读**：模块不导出任何 compute（写面），也从不调用 `post`。

import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('./client', () => ({
  default: { get: vi.fn(), post: vi.fn() },
}))

import api from './client'
import * as factorAnalytics from './factorAnalytics'

const get = api.get as unknown as ReturnType<typeof vi.fn>
const post = api.post as unknown as ReturnType<typeof vi.fn>

describe('factorAnalytics 客户端', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('列表走 /api/factor-analytics/factors', async () => {
    get.mockResolvedValue({ factors: [], supported: [] })
    await factorAnalytics.listFactorAnalytics()
    expect(get).toHaveBeenCalledWith('/api/factor-analytics/factors')
  })

  it('分位收益 / IC 默认不带窗口参数（用 core 的 90 天默认）', async () => {
    get.mockResolvedValue({ points: [] })

    await factorAnalytics.getFactorReturns('momentum')
    await factorAnalytics.getFactorIC('momentum')

    expect(get).toHaveBeenNthCalledWith(1, '/api/factor-analytics/factors/momentum/returns')
    expect(get).toHaveBeenNthCalledWith(2, '/api/factor-analytics/factors/momentum/ic')
  })

  it('显式窗口拼成 start / end（YYYY-MM-DD），并对因子名做 URL 编码', async () => {
    get.mockResolvedValue({ points: [] })

    await factorAnalytics.getFactorReturns('a b', { start: '2024-01-01', end: '2024-01-31' })

    expect(get).toHaveBeenCalledWith(
      '/api/factor-analytics/factors/a%20b/returns?start=2024-01-01&end=2024-01-31',
    )
  })

  it('只读：模块没有 compute 写面，也从不发 POST', async () => {
    get.mockResolvedValue({ factors: [], supported: [] })
    await factorAnalytics.listFactorAnalytics()

    expect(Object.keys(factorAnalytics)).toEqual(
      expect.arrayContaining(['listFactorAnalytics', 'getFactorReturns', 'getFactorIC']),
    )
    expect(Object.keys(factorAnalytics).some((k) => /compute/i.test(k))).toBe(false)
    expect(post).not.toHaveBeenCalled()
  })
})
