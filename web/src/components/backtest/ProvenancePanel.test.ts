// ProvenancePanel.test.ts — UI-V2-P1A-PROVENANCE-DISPLAY 的三条机械判据。
//
// 这三条对应账本验收：全字段渲染 / data_version 缺失显示「未登记」/ 503 显示
// 「暂不可用」且可重试。断言的落点都是**屏幕上读得到的字**，不是内部状态。

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ApiError } from '@/api/client'
import type { RunProvenance } from '@/api/provenance'

const holder = vi.hoisted(() => ({ get: vi.fn() }))

vi.mock('@/api/provenance', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/provenance')>()
  return {
    ...actual,
    getRunProvenance: (...args: unknown[]) => holder.get(...args),
  }
})

import ProvenancePanel from './ProvenancePanel.vue'

const DATASET = 'b'.repeat(64)
const RUN_SPEC = 'a'.repeat(64)
const RISK_RULES = 'c'.repeat(64)

function full(over: Partial<RunProvenance> = {}): RunProvenance {
  return {
    run_id: 'bt-1',
    run_spec_hash: RUN_SPEC,
    dataset_snapshot_hash: DATASET,
    risk_rules_hash: RISK_RULES,
    strategy_ref: 'momentum@v3',
    artifact_uri: null,
    artifact_hash: null,
    version_hash: null,
    params_hash: 'd'.repeat(64),
    seed: 42,
    kernel: 'go',
    engine_version: '1.2.3',
    fill_timing: 'next_open',
    result_status: 'completed',
    created_at: '2026-05-06T10:30:00Z',
    data_version: '1d:2025-12-31+n=9780',
    ...over,
  }
}

async function render() {
  const w = mount(ProvenancePanel, { props: { runId: 'bt-1' } })
  await flushPromises()
  return w
}

beforeEach(() => {
  vi.clearAllMocks()
  // happy-dom 的 navigator.clipboard 是只读 getter，只能 defineProperty 覆盖
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  })
  holder.get.mockResolvedValue(full())
})

describe('ProvenancePanel — 血缘展示', () => {
  it('全字段渲染：三 hash / seed / 数据版本 / 执行口径都在屏幕上', async () => {
    const w = await render()

    expect(holder.get).toHaveBeenCalledWith('bt-1')
    // 长值截断显示（完整值进 title / 复制），屏幕上不铺 64 位
    const dataset = w.find('[data-testid="prov-dataset-hash"]')
    expect(dataset.text()).toContain(`${DATASET.slice(0, 12)}…`)
    expect(dataset.text()).not.toContain(DATASET)
    expect(w.find('[data-testid="prov-run-spec-hash"]').text()).toContain(RUN_SPEC.slice(0, 12))
    expect(w.find('[data-testid="prov-risk-rules-hash"]').text()).toContain(RISK_RULES.slice(0, 12))
    expect(w.find('[data-testid="prov-seed"] .prov-hash').text()).toBe('42')
    expect(w.find('[data-testid="prov-data-version"]').text()).toBe('1d:2025-12-31+n=9780')
    expect(w.find('[data-testid="prov-kernel"]').text()).toBe('go')
    expect(w.find('[data-testid="prov-fill-timing"]').text()).toBe('next_open')
    expect(w.find('[data-testid="prov-strategy-ref"]').text()).toBe('momentum@v3')
    // 可空列显式写成「没有」，不是空白
    expect(w.find('[data-testid="prov-artifact-hash"]').text()).toBe('无独立字节码')
    expect(w.find('[data-testid="prov-version-hash"]').text()).toBe('未提供')
  })

  it('data_version 缺失：显示「数据版本未登记」，不显示 0 或空白', async () => {
    holder.get.mockResolvedValue(full({ data_version: undefined }))
    const w = await render()

    const cell = w.find('[data-testid="prov-data-version"]')
    expect(cell.exists()).toBe(true)
    expect(cell.text()).toBe('数据版本未登记')
    expect(cell.text()).not.toBe('')
    expect(cell.text()).not.toBe('0')
  })

  it('503：显示「暂不可用」且可重试，不渲染空表', async () => {
    holder.get.mockRejectedValueOnce(new ApiError(503, '服务暂时不可用'))
    const w = await render()

    const error = w.find('[data-testid="prov-error"]')
    expect(error.exists()).toBe(true)
    expect(error.text()).toContain('暂不可用')
    // 不把读面失败画成「字段为空」的表
    expect(w.find('[data-testid="prov-dataset-hash"]').exists()).toBe(false)

    await w.find('[data-testid="prov-retry"]').trigger('click')
    await flushPromises()

    expect(w.find('[data-testid="prov-dataset-hash"]').exists()).toBe(true)
    expect(w.find('[data-testid="prov-error"]').exists()).toBe(false)
  })

  it('409 未收尾：说清「还没写留痕」，不提供无意义的重试按钮', async () => {
    holder.get.mockRejectedValueOnce(
      new ApiError(409, 'run is not terminal', { code: 'provenance_not_ready' }),
    )
    const w = await render()

    const error = w.find('[data-testid="prov-error"]')
    expect(error.text()).toContain('尚未收尾')
    expect(w.find('[data-testid="prov-retry"]').exists()).toBe(false)
  })

  it('404：区分「运行不存在」与「从未产出血缘」（后者不是查询失败）', async () => {
    holder.get.mockRejectedValueOnce(new ApiError(404, 'not found', { code: 'job_not_found' }))
    const jobMissing = await render()
    expect(jobMissing.find('[data-testid="prov-error"]').text()).toContain('找不到这次运行')
    expect(jobMissing.find('[data-testid="prov-retry"]').exists()).toBe(false)

    holder.get.mockRejectedValueOnce(
      new ApiError(404, 'not found', { code: 'provenance_not_found' }),
    )
    const neverProduced = await render()
    expect(neverProduced.find('[data-testid="prov-error"]').text()).toContain('从未产出血缘')
  })

  it('500 provenance_missing：报完整性异常，不拿重试掩盖数据缺陷', async () => {
    holder.get.mockRejectedValueOnce(
      new ApiError(500, 'missing', { code: 'provenance_missing' }),
    )
    const w = await render()

    expect(w.find('[data-testid="prov-error"]').text()).toContain('完整性异常')
    expect(w.find('[data-testid="prov-retry"]').exists()).toBe(false)
  })

  it('网络错误（非 ApiError）：按「暂不可用」处理并允许重试', async () => {
    holder.get.mockRejectedValueOnce(new TypeError('fetch failed'))
    const w = await render()

    expect(w.find('[data-testid="prov-error"]').text()).toContain('暂不可用')
    expect(w.find('[data-testid="prov-retry"]').exists()).toBe(true)
  })

  it('可空列各有明确说法：seed / 风控 / 参数 / 版本身份 / 结论 / 时间', async () => {
    holder.get.mockResolvedValue(
      full({
        seed: null,
        risk_rules_hash: '',
        params_hash: '',
        version_hash: null,
        result_status: null,
        created_at: null,
      }),
    )
    const w = await render()

    expect(w.find('[data-testid="prov-seed"]').text()).toContain('未登记')
    expect(w.find('[data-testid="prov-risk-rules-hash"]').text()).toContain('未配置')
    expect(w.find('[data-testid="prov-params-hash"]').text()).toContain('未登记')
    expect(w.find('[data-testid="prov-version-hash"]').text()).toBe('未提供')
    expect(w.find('[data-testid="prov-run-status"]').text()).toBe('未收尾')
    expect(w.find('[data-testid="prov-created-at"]').text()).toBe('未登记')
  })

  it('复制：拿到的是完整 hash，不是屏幕上的截断值', async () => {
    const w = await render()

    await w.find('[data-testid="prov-dataset-hash"]').trigger('click')
    await flushPromises()

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(DATASET)
    expect(w.find('[data-testid="prov-dataset-hash"]').text()).toContain('已复制')
  })

  it('剪贴板不可用：不崩、也不谎称已复制', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const w = await render()

    await w.find('[data-testid="prov-dataset-hash"]').trigger('click')
    await flushPromises()

    expect(writeText).toHaveBeenCalled()
    expect(w.find('[data-testid="prov-dataset-hash"]').text()).not.toContain('已复制')
  })

  it('runId 为空：不请求读面（没有可查的运行）', async () => {
    const w = mount(ProvenancePanel, { props: { runId: null } })
    await flushPromises()

    expect(holder.get).not.toHaveBeenCalled()
    expect(w.find('[data-testid="prov-loading"]').exists()).toBe(false)
    expect(w.find('[data-testid="prov-dataset-hash"]').exists()).toBe(false)
  })

  it('把 dataset hash 交给同级的数据集快照面板（不重复请求血缘）', async () => {
    const w = await render()
    expect(w.emitted('dataset-hash')?.[0]).toEqual([DATASET])
  })

  it('血缘没读到时发空 hash，避免沿用上一次运行的快照状态', async () => {
    holder.get.mockRejectedValueOnce(new ApiError(503, '服务暂时不可用'))
    const w = await render()
    expect(w.emitted('dataset-hash')?.at(-1)).toEqual([''])
  })
})
