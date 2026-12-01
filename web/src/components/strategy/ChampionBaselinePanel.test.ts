// ChampionBaselinePanel.test.ts — v2 §4 UI 增量「V1 基线状态」的机械判据。
//
// 每条断言都钉一条会被误读的路径：
//   - 503 + code 被画成「未冻结」 ⇒ 「读不到」被洗成「安全」；
//   - 200 缺 frozen 字段被当成 false ⇒ 契约违约被洗成「未冻结」；
//   - 未冻结被写成「通过」 ⇒ 「没冻结」被冒充成门禁结论；
//   - 字段缺席被补 0 / 空白 ⇒ 没登记被冒充成有读数。
//
// 破坏腿：把 503 分支并进 `frozen === false` 渲染，或把缺失 `frozen` 的检查
// 去掉 ⇒ 下列用例必红。

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ApiError } from '@/api/client'
import type { ChampionFreezeState } from '@/api/champion'

const holder = vi.hoisted(() => ({ get: vi.fn() }))

vi.mock('@/api/champion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/champion')>()
  return {
    ...actual,
    getChampionFreezeState: () => holder.get(),
  }
})

import ChampionBaselinePanel from './ChampionBaselinePanel.vue'

function frozenState(over: Partial<ChampionFreezeState> = {}): ChampionFreezeState {
  return {
    frozen: true,
    strategy_id: 'builtin:momentum@v1',
    identity_hash: 'sha256:abc123',
    since: '2026-05-01T09:00:00Z',
    actor: 'alice',
    reason: 'V1 冻结',
    reference: 'reports/v2/E-V44-3',
    explain: 'V1 已冻结',
    events: [
      {
        kind: 'freeze',
        strategy_id: 'builtin:momentum@v1',
        identity_hash: 'sha256:abc123',
        actor: 'alice',
        reason: 'V1 冻结',
        reference: 'reports/v2/E-V44-3',
        at: '2026-05-01T09:00:00Z',
      },
    ],
    ...over,
  }
}

function unfrozenState(over: Partial<ChampionFreezeState> = {}): ChampionFreezeState {
  return {
    frozen: false,
    explain: 'V1 尚未冻结：等待冻结清单填值与复核。',
    events: [],
    ...over,
  }
}

async function render(value: ChampionFreezeState) {
  holder.get.mockResolvedValue(value)
  const w = mount(ChampionBaselinePanel)
  await flushPromises()
  return w
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('ChampionBaselinePanel — 已冻结', () => {
  it('200 + frozen:true：状态、身份与审计事件按读面展示', async () => {
    const w = await render(frozenState())

    expect(holder.get).toHaveBeenCalledTimes(1)
    expect(w.find('[data-testid="champion-freeze-status"]').text()).toBe('已冻结')
    expect(w.find('[data-testid="champion-strategy-id"]').text()).toBe('builtin:momentum@v1')
    expect(w.find('[data-testid="champion-identity-hash"]').text()).toBe('sha256:abc123')
    expect(w.find('[data-testid="champion-actor"]').text()).toBe('alice')
    expect(w.find('[data-testid="champion-since"]').text()).toBe('2026-05-01T09:00:00Z')
    expect(w.find('[data-testid="champion-freeze-unfrozen"]').exists()).toBe(false)
    expect(w.find('[data-testid="champion-freeze-events"]').text()).toContain('冻结')
    expect(w.find('[data-testid="champion-freeze-events"]').text()).toContain('alice')
  })

  it('字段缺席写「未登记」，不补 0 / 空白', async () => {
    const w = await render(
      frozenState({ strategy_id: '', identity_hash: undefined, actor: '   ', reference: undefined }),
    )

    expect(w.find('[data-testid="champion-strategy-id"]').text()).toBe('未登记')
    expect(w.find('[data-testid="champion-identity-hash"]').text()).toBe('未登记')
    expect(w.find('[data-testid="champion-actor"]').text()).toBe('未登记')
    expect(w.find('[data-testid="champion-reference"]').text()).toBe('未登记')
  })
})

describe('ChampionBaselinePanel — 未冻结', () => {
  it('200 + frozen:false：显式「未冻结」并带 explain；没有事件写「未登记」', async () => {
    const w = await render(unfrozenState())

    expect(w.find('[data-testid="champion-freeze-status"]').text()).toBe('未冻结')
    const alert = w.find('[data-testid="champion-freeze-unfrozen"]')
    expect(alert.exists()).toBe(true)
    expect(alert.text()).toContain('V1 尚未冻结')
    expect(w.find('[data-testid="champion-freeze-events"]').exists()).toBe(false)
    expect(w.find('[data-testid="champion-freeze-events-empty"]').text()).toContain('未登记')
    // 「未冻结」不等于「通过」：页面必须把这句话说清楚
    expect(w.find('[data-testid="champion-freeze-head-note"]').text()).toContain('不等于基线已验收通过')
  })

  it('解冻字段存在时单列解冻记录，不吞掉', async () => {
    const w = await render(
      unfrozenState({
        unfrozen_at: '2026-06-01T10:00:00Z',
        unfrozen_actor: 'bob',
        unfreeze_reference: 'reports/v2/E-V44-4',
      }),
    )

    expect(w.find('[data-testid="champion-unfreeze-block"]').exists()).toBe(true)
    expect(w.find('[data-testid="champion-unfrozen-at"]').text()).toBe('2026-06-01T10:00:00Z')
    expect(w.find('[data-testid="champion-unfrozen-actor"]').text()).toBe('bob')
    expect(w.find('[data-testid="champion-unfreeze-reference"]').text()).toBe('reports/v2/E-V44-4')
  })
})

describe('ChampionBaselinePanel — 读不到 ≠ 未冻结', () => {
  it.each([
    ['freeze_store_unavailable', '冻结日志不可读或未接线'],
    ['freeze_chain_broken', '哈希链断裂'],
    ['freeze_state_undecidable', '不自洽'],
  ])('503 + %s：状态不可判定，不渲染「未冻结」状态位', async (code, expected) => {
    holder.get.mockRejectedValue(new ApiError(503, '服务暂时不可用，请稍后重试', { code }))
    const w = mount(ChampionBaselinePanel)
    await flushPromises()

    expect(w.find('[data-testid="champion-freeze-status"]').exists()).toBe(false)
    const err = w.find('[data-testid="champion-freeze-error"]')
    expect(err.exists()).toBe(true)
    expect(err.text()).toContain(expected)
    expect(err.text()).toContain('不代表「未冻结」')
    expect(w.find('[data-testid="champion-freeze-retry"]').exists()).toBe(true)
  })

  it('200 但缺 frozen 字段：按契约违约处理，不按「未冻结」', async () => {
    holder.get.mockResolvedValue({ explain: '缺字段' })
    const w = mount(ChampionBaselinePanel)
    await flushPromises()

    expect(w.find('[data-testid="champion-freeze-status"]').exists()).toBe(false)
    const contract = w.find('[data-testid="champion-freeze-contract-error"]')
    expect(contract.exists()).toBe(true)
    expect(contract.text()).toContain('不按「未冻结」处理')
  })

  it('404：读面未提供，不当成「未冻结」，也不给重试', async () => {
    holder.get.mockRejectedValue(new ApiError(404, '请求的资源不存在'))
    const w = mount(ChampionBaselinePanel)
    await flushPromises()

    expect(w.find('[data-testid="champion-freeze-status"]').exists()).toBe(false)
    const err = w.find('[data-testid="champion-freeze-error"]')
    expect(err.text()).toContain('读面未提供')
    expect(w.find('[data-testid="champion-freeze-retry"]').exists()).toBe(false)
  })

  it('网络失败后可重试：重试成功才渲染状态位', async () => {
    holder.get.mockRejectedValueOnce(new ApiError(0, '网络连接失败'))
    const w = mount(ChampionBaselinePanel)
    await flushPromises()

    expect(w.find('[data-testid="champion-freeze-error"]').exists()).toBe(true)

    holder.get.mockResolvedValueOnce(unfrozenState())
    await w.find('[data-testid="champion-freeze-retry"]').trigger('click')
    await flushPromises()

    expect(w.find('[data-testid="champion-freeze-error"]').exists()).toBe(false)
    expect(w.find('[data-testid="champion-freeze-status"]').text()).toBe('未冻结')
  })
})
