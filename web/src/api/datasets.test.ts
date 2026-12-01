// datasets.test.ts — 只钉 URL 形状与三态类型口径。字段语义归 core（openapi
// DatasetSnapshot）与 data（fallback / fallback_from），UI 只消费、不改口径。

import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from './client'
import { getDatasetSnapshot } from './datasets'

vi.mock('./client', () => ({
  default: { get: vi.fn() },
}))

beforeEach(() => {
  vi.clearAllMocks()
})

describe('dataset snapshot 读面', () => {
  it('GET /api/datasets/{hash}，hash 走 encodeURIComponent', async () => {
    vi.mocked(api.get).mockResolvedValue({ hash: 'h', fallback: false, fallback_state: 'none' })
    await getDatasetSnapshot('a/b')
    expect(api.get).toHaveBeenCalledWith('/api/datasets/a%2Fb')
  })
})
