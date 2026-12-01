/**
 * 参数锁定口径档案的**会话内唯一态**。
 *
 * 页面（回测引擎 / 控制台快速回测）与组件（参数锁定面板）读的是同一个 ref：
 * 用户在面板里保存/清除后，发请求的那一侧立刻看到新值，不会出现「面板说锁了、
 * 请求没带」这种两套状态。持久化在 `utils/paramLock.ts`（刷新后仍在）。
 */

import { ref } from 'vue'
import type { LockedParams } from '@/types/api'
import {
  clearLockProfile,
  loadLockProfile,
  saveLockProfile,
  type SavedLockProfile,
} from '@/utils/paramLock'

const profile = ref<SavedLockProfile | null>(loadLockProfile())

export function useParamLock() {
  return {
    profile,
    /** 用户显式保存一版口径：返回带保存时间的档案（写库失败也照样可用）。 */
    save(params: LockedParams): SavedLockProfile {
      profile.value = saveLockProfile(params)
      return profile.value
    },
    clear(): void {
      clearLockProfile()
      profile.value = null
    },
  }
}
