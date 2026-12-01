// DatasetSnapshotPanel.test.ts — W6 数据集快照回退腿的机械判据。
//
// 每条断言都对着一条会被误读的路径：
//   - `source_uncovered` 借用 `none` 的样式/文案 ⇒ 「回退了但来源没覆盖」被读成「没有回退」；
//   - `502 dataset_snapshot_contract_invalid` 被画成空数据 ⇒ 契约失败被冒充成正常快照；
//   - 换一次运行还挂着上一份快照 ⇒ A 的回退状态署在 B 的 hash 上；
//   - 页面自动读快照 ⇒ 每次打开回测页都拉整份 bars。
//
// 破坏腿：把 source_uncovered 分支并进 none、或删掉 502 的契约不合法分支 ⇒ 下列用例必红。

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ApiError } from '@/api/client'
import type { DatasetSnapshot } from '@/api/datasets'

const holder = vi.hoisted(() => ({ get: vi.fn() }))

vi.mock('@/api/datasets', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/datasets')>()
  return {
    ...actual,
    getDatasetSnapshot: (...args: unknown[]) => holder.get(...args),
  }
})

import DatasetSnapshotPanel from './DatasetSnapshotPanel.vue'

const REQUESTED = 'b'.repeat(64)
const SERVED = 'c'.repeat(64)
const FROM = 'd'.repeat(64)

function snapshot(over: Partial<DatasetSnapshot> = {}): DatasetSnapshot {
  return {
    hash: REQUESTED,
    metadata: {
      universe: ['600000.SH', '000001.SZ'],
      window_start: '2024-01-01T00:00:00Z',
      window_end: '2024-06-30T00:00:00Z',
      frequency: '1d',
      data_version: '1d:2025-12-31+n=9780',
      adjustment_basis: 'qfq',
      as_of: '2026-05-06T10:20:00Z',
    },
    bars: {
      '600000.SH': [{}, {}],
      '000001.SZ': [{}],
    },
    digest: 'e'.repeat(64),
    fallback: false,
    fallback_state: 'none',
    ...over,
  }
}

async function renderAndLoad(over: Partial<DatasetSnapshot> = {}) {
  holder.get.mockResolvedValue(snapshot(over))
  const w = mount(DatasetSnapshotPanel, { props: { hash: REQUESTED } })
  await flushPromises()
  await w.find('[data-testid="ds-load"]').trigger('click')
  await flushPromises()
  return w
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('DatasetSnapshotPanel — 读取时机', () => {
  it('挂载后不自动读快照（bars 可能很大），点击才发请求', async () => {
    const w = mount(DatasetSnapshotPanel, { props: { hash: REQUESTED } })
    await flushPromises()

    expect(holder.get).not.toHaveBeenCalled()
    expect(w.find('[data-testid="ds-idle"]').exists()).toBe(true)

    holder.get.mockResolvedValue(snapshot())
    await w.find('[data-testid="ds-load"]').trigger('click')
    await flushPromises()

    expect(holder.get).toHaveBeenCalledTimes(1)
    expect(holder.get).toHaveBeenCalledWith(REQUESTED)
  })

  it('hash 为空：不请求读面（没有可查的快照）', async () => {
    const w = mount(DatasetSnapshotPanel, { props: { hash: '' } })
    await flushPromises()
    await w.find('[data-testid="ds-load"]').trigger('click')
    await flushPromises()

    expect(holder.get).not.toHaveBeenCalled()
    expect(w.find('[data-testid="ds-idle"]').exists()).toBe(true)
  })
})

describe('DatasetSnapshotPanel — fallback_state 三态', () => {
  it('none：显示「没有回退」，且不出现另外两态的块', async () => {
    const w = await renderAndLoad()

    expect(w.find('[data-testid="ds-fallback-none"]').text()).toContain('没有回退')
    expect(w.find('[data-testid="ds-fallback-previous"]').exists()).toBe(false)
    expect(w.find('[data-testid="ds-fallback-source-uncovered"]').exists()).toBe(false)
    expect(w.find('[data-testid="ds-fallback-from"]').exists()).toBe(false)
    expect(w.find('[data-testid="ds-hash-served"]').attributes('title')).toBe(REQUESTED)
  })

  it('previous：显示「已回退」与 fallback_from 来源，实际 hash 与请求 hash 不同', async () => {
    const w = await renderAndLoad({
      hash: SERVED,
      fallback: true,
      fallback_from: FROM,
      fallback_state: 'previous',
    })

    expect(w.find('[data-testid="ds-fallback-previous"]').text()).toContain('已回退到上一快照')
    expect(w.find('[data-testid="ds-fallback-from"]').text()).toBe(FROM)
    expect(w.find('[data-testid="ds-hash-served"]').attributes('title')).toBe(SERVED)
    expect(w.find('[data-testid="ds-hash-requested"]').attributes('title')).toBe(REQUESTED)
    expect(w.find('[data-testid="ds-fallback-none"]').exists()).toBe(false)
  })

  it('source_uncovered：独立显示，不借用「没有回退」的文案与样式', async () => {
    const w = await renderAndLoad({
      hash: SERVED,
      fallback: true,
      fallback_state: 'source_uncovered',
    })

    const block = w.find('[data-testid="ds-fallback-source-uncovered"]')
    expect(block.exists()).toBe(true)
    expect(block.text()).toContain('来源未覆盖')
    expect(block.text()).toContain('不等于')
    // 核心判据：不能被渲染成 none —— 标签说的是「回退了，但来源未覆盖」，
    // 且这一块带独立描边，不共用 none 的成功态样式
    expect(block.find('.n-tag').text()).toBe('回退了，但来源未覆盖')
    expect(block.classes()).toContain('ds-state-uncovered')
    expect(w.find('[data-testid="ds-fallback-none"]').exists()).toBe(false)
    // 来源没覆盖时不替它编一个 fallback_from
    expect(w.find('[data-testid="ds-fallback-from"]').exists()).toBe(false)
  })
})

describe('DatasetSnapshotPanel — 读面失败', () => {
  it('502 dataset_snapshot_contract_invalid：显示「快照契约不合法」，不渲染成空数据或无回退', async () => {
    holder.get.mockRejectedValueOnce(
      new ApiError(502, 'bad gateway', { code: 'dataset_snapshot_contract_invalid' }),
    )
    const w = mount(DatasetSnapshotPanel, { props: { hash: REQUESTED } })
    await flushPromises()
    await w.find('[data-testid="ds-load"]').trigger('click')
    await flushPromises()

    const alert = w.find('[data-testid="ds-error-alert"]')
    expect(alert.text()).toContain('快照契约不合法')
    expect(w.find('[data-testid="ds-fallback-state"]').exists()).toBe(false)
    expect(w.find('[data-testid="ds-fallback-none"]').exists()).toBe(false)
    expect(w.find('[data-testid="ds-retry"]').exists()).toBe(true)
  })

  it('重试成功后回到正常快照展示', async () => {
    holder.get.mockRejectedValueOnce(
      new ApiError(502, 'bad gateway', { code: 'dataset_snapshot_contract_invalid' }),
    )
    const w = mount(DatasetSnapshotPanel, { props: { hash: REQUESTED } })
    await flushPromises()
    await w.find('[data-testid="ds-load"]').trigger('click')
    await flushPromises()

    holder.get.mockResolvedValue(snapshot())
    await w.find('[data-testid="ds-retry"]').trigger('click')
    await flushPromises()

    expect(w.find('[data-testid="ds-error"]').exists()).toBe(false)
    expect(w.find('[data-testid="ds-fallback-none"]').exists()).toBe(true)
  })

  it('404 snapshot_not_found：说「没有这个快照」，不提供重试', async () => {
    holder.get.mockRejectedValueOnce(new ApiError(404, 'not found', { code: 'snapshot_not_found' }))
    const w = mount(DatasetSnapshotPanel, { props: { hash: REQUESTED } })
    await flushPromises()
    await w.find('[data-testid="ds-load"]').trigger('click')
    await flushPromises()

    expect(w.find('[data-testid="ds-error-alert"]').text()).toContain('没有这个快照')
    expect(w.find('[data-testid="ds-retry"]').exists()).toBe(false)
  })

  it('500 snapshot_frozen：说「快照冻结」，不与「没有回退」混淆', async () => {
    holder.get.mockRejectedValueOnce(new ApiError(500, 'frozen', { code: 'snapshot_frozen' }))
    const w = mount(DatasetSnapshotPanel, { props: { hash: REQUESTED } })
    await flushPromises()
    await w.find('[data-testid="ds-load"]').trigger('click')
    await flushPromises()

    expect(w.find('[data-testid="ds-error-alert"]').text()).toContain('快照冻结')
    expect(w.find('[data-testid="ds-fallback-none"]').exists()).toBe(false)
  })

  it('503（非契约缺陷）：说「读面暂不可用」，可重试', async () => {
    holder.get.mockRejectedValueOnce(new ApiError(503, '服务暂时不可用'))
    const w = mount(DatasetSnapshotPanel, { props: { hash: REQUESTED } })
    await flushPromises()
    await w.find('[data-testid="ds-load"]').trigger('click')
    await flushPromises()

    expect(w.find('[data-testid="ds-error-alert"]').text()).toContain('快照读面暂不可用')
    expect(w.find('[data-testid="ds-retry"]').exists()).toBe(true)
  })

  it('其余 4xx：报「读取快照失败」并带上服务端原话', async () => {
    holder.get.mockRejectedValueOnce(new ApiError(400, 'bad hash'))
    const w = mount(DatasetSnapshotPanel, { props: { hash: REQUESTED } })
    await flushPromises()
    await w.find('[data-testid="ds-load"]').trigger('click')
    await flushPromises()

    expect(w.find('[data-testid="ds-error-alert"]').text()).toContain('读取快照失败')
    expect(w.find('[data-testid="ds-error-alert"]').text()).toContain('bad hash')
  })

  it('网络错误（非 ApiError）：按「暂不可用」处理，不冒充无快照', async () => {
    holder.get.mockRejectedValueOnce(new TypeError('fetch failed'))
    const w = mount(DatasetSnapshotPanel, { props: { hash: REQUESTED } })
    await flushPromises()
    await w.find('[data-testid="ds-load"]').trigger('click')
    await flushPromises()

    expect(w.find('[data-testid="ds-error-alert"]').text()).toContain('快照读面暂不可用')
    expect(w.find('[data-testid="ds-fallback-state"]').exists()).toBe(false)
  })
})

describe('DatasetSnapshotPanel — 元数据缺省', () => {
  it('metadata / bars / digest 缺席：逐项写「未登记」，不落 0 或空', async () => {
    const w = await renderAndLoad({ metadata: undefined, bars: undefined, digest: undefined })

    expect(w.find('[data-testid="ds-data-version"]').text()).toBe('未登记')
    expect(w.find('[data-testid="ds-window"]').text()).toBe('未登记')
    expect(w.find('[data-testid="ds-adjustment"]').text()).toBe('未登记')
    expect(w.find('[data-testid="ds-bars"]').text()).toBe('未登记')
    expect(w.find('[data-testid="ds-digest"]').text()).toBe('未登记')
    expect(w.find('[data-testid="ds-as-of"]').text()).toBe('未登记')
  })

  it('短 hash 不截断；标的与条数按 bars 实算', async () => {
    const w = await renderAndLoad({ hash: 'abc123' })

    expect(w.find('[data-testid="ds-hash-served"]').text()).toBe('abc123')
    expect(w.find('[data-testid="ds-bars"]').text()).toBe('2 个标的 / 3 条')
  })
})

describe('DatasetSnapshotPanel — 换运行不串台', () => {
  it('hash 变了回到「未读取」，旧快照不残留在新 hash 下', async () => {
    const w = await renderAndLoad()
    expect(w.find('[data-testid="ds-fallback-none"]').exists()).toBe(true)

    await w.setProps({ hash: 'f'.repeat(64) })

    expect(w.find('[data-testid="ds-fallback-none"]').exists()).toBe(false)
    expect(w.find('[data-testid="ds-idle"]').exists()).toBe(true)
  })
})
