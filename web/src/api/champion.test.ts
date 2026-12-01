// champion.test.ts — 只钉 URL 形状。字段语义归 core（openapi getChampionFreezeState），
// UI 只消费、不改口径。

import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from './client'
import { getChampionFreezeState } from './champion'

vi.mock('./client', () => ({
  default: { get: vi.fn() },
}))

beforeEach(() => {
  vi.clearAllMocks()
})

describe('V1 冻结状态读面', () => {
  it('GET /api/champion/freeze', async () => {
    vi.mocked(api.get).mockResolvedValue({ frozen: false, explain: '未冻结', events: [] })
    await getChampionFreezeState()
    expect(api.get).toHaveBeenCalledWith('/api/champion/freeze')
  })
})
