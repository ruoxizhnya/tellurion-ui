// WalkForwardBatch.test.ts —— `CORE-WALKFORWARD-REPORT-NONFINITE` 的用户可见那一半。
//
// 后端把非有限指标导出为 `null` 并在 `undefined_metrics` 里写明原因；页面
// **不得**把 null 当 0（那会把「未定义」伪装成「零衰减 = 最好」），必须显示
// 「未定义」并列出原因。
//
// 破坏腿：把 fmt 的 `v === null ⇒ '未定义'` 改回 `—`/0，或删掉 undefined_metrics
// 提示 ⇒ 本用例红。

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import type { WalkForwardReport } from '@/api/walkforward'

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
    ...overrides,
  }
}

async function renderAndRun() {
  const wrapper = mount(WalkForwardBatch)
  await flushPromises()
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
