// WalkForwardBatch.test.ts —— 两条用户可见的判据：
//
// 1. `CORE-WALKFORWARD-REPORT-NONFINITE`：非有限指标导出为 `null` 并在
//    `undefined_metrics` 里写明原因，页面**不得**把 null 当 0。
// 2. V-27 泄漏控制：`purge_embargo` 必填（页面不代填默认值，缺了就在本地拦下
//    并说明原因）；报告里的 `leakage_control` 必须显示出来 ——
//    `oos_valid=false` / `oos_status=unlocked` 时显式写「本次不是有效样本外证据」，
//    不能只显示成功。
//
// 破坏腿：删掉 `resolveBand` 的缺省拦截、把 `isLockedEvidence` 改成只看
// `oos_valid`、或删掉未锁定警告 ⇒ 相应用例红。

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import type { LeakageControl, WalkForwardReport } from '@/api/walkforward'

const holder = vi.hoisted(() => ({
  runWalkForward: vi.fn(),
  runBatch: vi.fn(),
  getBatchReport: vi.fn(),
}))

vi.mock('@/api/walkforward', () => ({
  runWalkForward: (...args: unknown[]) => holder.runWalkForward(...args),
  runBatch: (...args: unknown[]) => holder.runBatch(...args),
  getBatchReport: (...args: unknown[]) => holder.getBatchReport(...args),
  batchExportUrl: (id: string) => `/api/batch/${id}/export/json`,
}))

vi.mock('@/api/authToken', () => ({ getAccessToken: () => 'token' }))

import WalkForwardBatch from './WalkForwardBatch.vue'

/** 服务端已签发并复判测试窗锁的自证块（生产入口的正常形态）。 */
function makeLockedLeakage(overrides: Partial<LeakageControl> = {}): LeakageControl {
  return {
    purge_embargo: { purge_days: 5, embargo_days: 2, gap_days: 7, source: 'request' },
    test_window_lock: {
      locked: true,
      digest: 'sha256:0123456789abcdef',
      folds: 4,
      issuer: 'core.walkforward',
      issued_at: '2026-12-01T00:00:00Z',
    },
    oos_valid: true,
    oos_status: 'locked',
    ...overrides,
  }
}

/** 批量侧形态：隔离带配了，但没有测试窗锁。 */
function makeUnlockedLeakage(): LeakageControl {
  return {
    purge_embargo: { purge_days: 5, embargo_days: 0, gap_days: 5, source: 'batch_config' },
    test_window_lock: { locked: false },
    oos_valid: false,
    oos_status: 'unlocked',
    warnings: ['批量引擎不签发测试窗锁：本任务的 walk-forward 只作稳健性参考，不得作为样本外证据'],
  }
}

function makeReport(overrides: Partial<WalkForwardReport> = {}): WalkForwardReport {
  return {
    strategy_id: 'ma_cross',
    universe: '600000,000001',
    windows: [
      {
        window_index: 0,
        train_start: '2026-09-01',
        train_end: '2026-10-31',
        test_start: '2026-11-03',
        test_end: '2026-11-13',
        train_sharpe: 0.0000001,
        test_sharpe: 0.8,
        test_return: 0.02,
        test_max_drawdown: -0.01,
        oos_vs_train: 0,
      },
    ],
    avg_test_sharpe: 0.8,
    avg_test_return: 0.02,
    avg_test_max_drawdown: -0.01,
    avg_degradation: 1,
    pass_rate: 1,
    overall_pass: true,
    std_test_sharpe: 0,
    std_degradation: 0,
    overfit_score: 0,
    prob_no_overfit: 1,
    stability_score: 1,
    leakage_control: makeLockedLeakage(),
    ...overrides,
  }
}

/** naive 的 NInputNumber 把 data-testid 落在外层 div 上，值要打在真正的 input 上。 */
async function fillBand(wrapper: ReturnType<typeof mount>, purge: string, embargo: string) {
  const purgeInput = wrapper.find('[data-testid="wf-purge-days"] input')
  await purgeInput.setValue(purge)
  await purgeInput.trigger('blur')
  const embargoInput = wrapper.find('[data-testid="wf-embargo-days"] input')
  await embargoInput.setValue(embargo)
  await embargoInput.trigger('blur')
  await flushPromises()
}

async function renderAndRun() {
  const wrapper = mount(WalkForwardBatch)
  await flushPromises()
  await fillBand(wrapper, '5', '2')
  await wrapper.find('[data-testid="wf-run"]').trigger('click')
  await flushPromises()
  return wrapper
}

describe('WalkForwardBatch.vue — 未定义指标', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('null 指标显示「未定义」并列出 undefined_metrics 的原因', async () => {
    holder.runWalkForward.mockResolvedValue(
      makeReport({
        avg_test_sharpe: null,
        avg_degradation: null,
        undefined_metrics: [
          { metric: 'avg_degradation', reason: 'train_sharpe ≈ 0 ⇒ 分母 ≈ 0 ⇒ 比值无定义' },
        ],
        windows: [
          {
            window_index: 0,
            train_start: '2026-09-01',
            train_end: '2026-10-31',
            test_start: '2026-11-03',
            test_end: '2026-11-13',
            train_sharpe: 0.0000001,
            test_sharpe: 0.8,
            test_return: 0.02,
            test_max_drawdown: -0.01,
            oos_vs_train: null,
            undefined_metrics: [
              { metric: 'oos_vs_train', reason: 'train_sharpe ≈ 0 ⇒ 分母 ≈ 0 ⇒ 比值无定义' },
            ],
          },
        ],
      }),
    )

    const wrapper = await renderAndRun()

    const alert = wrapper.find('[data-testid="wf-undefined"]')
    expect(alert.exists()).toBe(true)
    expect(alert.text()).toContain('avg_degradation')
    expect(alert.text()).toContain('train_sharpe ≈ 0')
    // 报告区出现「未定义」文字，而不是 0。
    expect(wrapper.find('[data-testid="wf-report"]').text()).toContain('未定义')
  })

  it('全部有限时不出现未定义提示', async () => {
    holder.runWalkForward.mockResolvedValue(makeReport())

    const wrapper = await renderAndRun()

    expect(wrapper.find('[data-testid="wf-report"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="wf-undefined"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="wf-report"]').text()).not.toContain('未定义')
  })
})

describe('WalkForwardBatch.vue — 隔离带必填', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('没填隔离带就不发请求，并说明为什么被拦下', async () => {
    const wrapper = mount(WalkForwardBatch)
    await flushPromises()

    await wrapper.find('[data-testid="wf-run"]').trigger('click')
    await flushPromises()

    expect(holder.runWalkForward).not.toHaveBeenCalled()
    const error = wrapper.find('[data-testid="wf-error"]')
    expect(error.exists()).toBe(true)
    expect(error.text()).toContain('隔离带必填')
    expect(error.text()).toContain('不能作为样本外证据')
  })

  it('purge 与 embargo 都是 0 一样拦下（等于没有隔离带）', async () => {
    const wrapper = mount(WalkForwardBatch)
    await flushPromises()
    await fillBand(wrapper, '0', '0')

    await wrapper.find('[data-testid="wf-run"]').trigger('click')
    await flushPromises()

    expect(holder.runWalkForward).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="wf-error"]').text()).toContain('≥1')
  })

  it('填了隔离带就按请求显式发出的值提交（不代填默认值）', async () => {
    holder.runWalkForward.mockResolvedValue(makeReport())

    const wrapper = mount(WalkForwardBatch)
    await flushPromises()
    await fillBand(wrapper, '5', '2')
    await wrapper.find('[data-testid="wf-run"]').trigger('click')
    await flushPromises()

    expect(holder.runWalkForward).toHaveBeenCalledTimes(1)
    const req = holder.runWalkForward.mock.calls[0][0] as {
      purge_embargo: { purge_days: number; embargo_days: number }
    }
    expect(req.purge_embargo).toEqual({ purge_days: 5, embargo_days: 2 })
  })
})

describe('WalkForwardBatch.vue — leakage_control 自证块', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('oos_valid=false / oos_status=unlocked 时显式写「本次不是有效样本外证据」', async () => {
    holder.runWalkForward.mockResolvedValue(
      makeReport({ leakage_control: makeUnlockedLeakage() }),
    )

    const wrapper = await renderAndRun()

    const alert = wrapper.find('[data-testid="wf-leakage-invalid"]')
    expect(alert.exists()).toBe(true)
    expect(alert.text()).toContain('本次不是有效样本外证据')
    expect(alert.text()).toContain('oos_status = unlocked')
    expect(alert.text()).toContain('不得作为样本外证据')
    // 未锁定时不得出现任何「有效样本外证据」的正向文案。
    expect(wrapper.find('[data-testid="wf-leakage-valid"]').exists()).toBe(false)
  })

  it('已锁定且有效时给出隔离带与锁的 digest / 折数', async () => {
    holder.runWalkForward.mockResolvedValue(makeReport())

    const wrapper = await renderAndRun()

    expect(wrapper.find('[data-testid="wf-leakage-valid"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="wf-leakage-invalid"]').exists()).toBe(false)
    const band = wrapper.find('[data-testid="wf-leakage-band"]').text()
    expect(band).toContain('purge 5')
    expect(band).toContain('gap 7')
    expect(band).toContain('request')
    expect(wrapper.find('[data-testid="wf-leakage-digest"]').text()).toContain('sha256:0123')
    expect(wrapper.find('[data-testid="wf-leakage-lock"]').text()).toContain('4 折')
  })

  it('响应缺少自证块时写「无法自证」，不当成成功', async () => {
    holder.runWalkForward.mockResolvedValue(makeReport({ leakage_control: undefined }))

    const wrapper = await renderAndRun()

    const missing = wrapper.find('[data-testid="wf-leakage-missing"]')
    expect(missing.exists()).toBe(true)
    expect(missing.text()).toContain('不得作为样本外证据')
    expect(wrapper.find('[data-testid="wf-leakage-valid"]').exists()).toBe(false)
  })
})

describe('WalkForwardBatch.vue — 批量侧隔离带与未锁定提示', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  async function mountBatchTab() {
    const wrapper = mount(WalkForwardBatch)
    await flushPromises()
    const tab = wrapper.findAll('.n-tabs-tab').find((t) => t.text().includes('批量回测'))
    expect(tab).toBeTruthy()
    await tab!.trigger('click')
    await flushPromises()
    return wrapper
  }

  async function enableRunWF(wrapper: ReturnType<typeof mount>) {
    await wrapper.find('[data-testid="batch-runwf"]').trigger('click')
    await flushPromises()
  }

  it('开了 walk-forward 却没给隔离带 ⇒ 拦下，不发请求', async () => {
    const wrapper = await mountBatchTab()
    await enableRunWF(wrapper)

    await wrapper.find('[data-testid="batch-run"]').trigger('click')
    await flushPromises()

    expect(holder.runBatch).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="batch-error"]').text()).toContain('隔离带必填')
  })

  it('给了隔离带 ⇒ 配置里带 wf_purge_days / wf_embargo_days', async () => {
    holder.runBatch.mockResolvedValue({
      batch_id: 'b1',
      created_at: '',
      completed_at: '',
      status: 'completed',
      total_tasks: 1,
      completed: 1,
      failed: 0,
      duration_ms: 1,
      results: [],
      summary: null,
    })
    const wrapper = await mountBatchTab()
    await enableRunWF(wrapper)

    const purge = wrapper.find('[data-testid="batch-wf-purge"] input')
    await purge.setValue('5')
    await purge.trigger('blur')
    const embargo = wrapper.find('[data-testid="batch-wf-embargo"] input')
    await embargo.setValue('0')
    await embargo.trigger('blur')
    await flushPromises()

    await wrapper.find('[data-testid="batch-run"]').trigger('click')
    await flushPromises()

    expect(holder.runBatch).toHaveBeenCalledTimes(1)
    const req = holder.runBatch.mock.calls[0][0] as {
      config: { wf_purge_days?: number; wf_embargo_days?: number }
    }
    expect(req.config.wf_purge_days).toBe(5)
    expect(req.config.wf_embargo_days).toBe(0)
  })

  it('批量结果未锁定 ⇒ 显式写「本批 walk-forward 不是有效样本外证据」', async () => {
    holder.runBatch.mockResolvedValue({
      batch_id: 'b1',
      created_at: '',
      completed_at: '',
      status: 'completed',
      total_tasks: 1,
      completed: 1,
      failed: 0,
      duration_ms: 1,
      results: [
        {
          task_id: 't1',
          strategy: 'ma_cross',
          status: 'success',
          duration_ms: 5,
          walk_forward: makeReport(),
          leakage_control: makeUnlockedLeakage(),
        },
      ],
      summary: null,
    })
    const wrapper = await mountBatchTab()
    await enableRunWF(wrapper)

    const purge = wrapper.find('[data-testid="batch-wf-purge"] input')
    await purge.setValue('5')
    await purge.trigger('blur')
    const embargo = wrapper.find('[data-testid="batch-wf-embargo"] input')
    await embargo.setValue('0')
    await embargo.trigger('blur')
    await flushPromises()

    await wrapper.find('[data-testid="batch-run"]').trigger('click')
    await flushPromises()

    const alert = wrapper.find('[data-testid="batch-leakage-invalid"]')
    expect(alert.exists()).toBe(true)
    expect(alert.text()).toContain('不是有效样本外证据')
    expect(alert.text()).toContain('不得作为样本外证据')
    expect(wrapper.find('[data-testid="batch-report"]').text()).toContain('不是样本外证据')
  })
})
