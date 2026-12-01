// composables/useParamLock.test.ts —— 会话内唯一态：保存/清除后两侧立刻看到同一版口径。
//
// 破坏腿：把 save 改成只写 localStorage 不更新 ref（面板说锁了、请求没带）⇒ 红。

import { describe, it, expect, beforeEach } from 'vitest'
import { useParamLock } from './useParamLock'
import { LOCK_STORAGE_KEY } from '@/utils/paramLock'

const params = { fill_timing: 'next_open' as const, slippage_rate: 0.001, commission_rate: 0.0003 }

beforeEach(() => {
  localStorage.clear()
  useParamLock().clear()
})

describe('useParamLock', () => {
  it('保存后 profile 立刻可读，且写进了本地档案', () => {
    const lock = useParamLock()
    const saved = lock.save(params)

    expect(lock.profile.value?.params).toEqual(params)
    expect(lock.profile.value?.savedAt).toBe(saved.savedAt)
    expect(localStorage.getItem(LOCK_STORAGE_KEY)).toContain('next_open')
  })

  it('清除后两侧都回到未锁定', () => {
    const lock = useParamLock()
    lock.save(params)
    lock.clear()

    expect(lock.profile.value).toBeNull()
    expect(localStorage.getItem(LOCK_STORAGE_KEY)).toBeNull()
  })
})
