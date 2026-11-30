// MonitorPanel.test.ts — W6「未评估态 / 回退态 / 对照态 / 证据展示」的机械判据。
//
// 每条断言都落在**屏幕上读得到的字**，对应一条会被误读的路径：
//   - monitor_unavailable 被画成一屏 0 ⇒ 未评估被冒充成「健康、零回退」；
//   - regime.fallbacks 被吞掉 ⇒ 「一整年 sideways」分不清是市场如此还是检测失败；
//   - drift.available=false 被当成「没漂移」 ⇒ 「没测」被说成「测了没问题」；
//   - observations=0 被写成 0 ⇒ 没观测被冒充成「观测到 0」。
//
// 破坏腿：把 `unavailable` 判断改成只看 status==='ok'，或把 fallbackText 的
// 「未登记」分支去掉、drift 的 available 判断去掉 ⇒ 下列用例必红。

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ApiError } from '@/api/client'
import type { BacktestMonitor } from '@/api/monitor'

const holder = vi.hoisted(() => ({ get: vi.fn() }))

vi.mock('@/api/monitor', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/monitor')>()
  return {
    ...actual,
    getBacktestMonitor: (...args: unknown[]) => holder.get(...args),
  }
})

// EvidenceProbe 用的是 useRouter（深链兜底），组件测试里给一个空壳即可
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

import MonitorPanel from './MonitorPanel.vue'

function healthy(over: Partial<BacktestMonitor> = {}): BacktestMonitor {
  return {
    backtest_id: 'bt-1',
    status: 'ok',
    computed_at: '2026-05-06T10:30:00Z',
    regime: {
      observations: 20,
      fallbacks: 0,
      trend_counts: { sideways: 20 },
      volatility_counts: { medium: 20 },
      dominant_trend: 'sideways',
      dominant_volatility: 'medium',
      first_date: '2024-01-02',
      last_date: '2024-01-31',
    },
    drift: {
      available: true,
      detected: false,
      statistic: 0.3,
    },
    performance: {
      observations: 20,
      rolling_sharpe: 0.1,
      max_drawdown: 0.02,
      win_rate: 0.45,
      consecutive_losses: 2,
    },
    ...over,
  }
}

async function render(over: Partial<BacktestMonitor> = {}) {
  holder.get.mockResolvedValue(healthy(over))
  const w = mount(MonitorPanel, { props: { runId: 'bt-1' } })
  await flushPromises()
  return w
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('MonitorPanel — 正常态', () => {
  it('ok：回退天数 / 主导状态 / 对照结论 / 滚动指标都按读面展示', async () => {
    const w = await render()

    expect(holder.get).toHaveBeenCalledWith('bt-1')
    expect(w.find('[data-testid="monitor-status"]').text()).toBe('监控正常')
    expect(w.find('[data-testid="monitor-regime-fallbacks"]').text()).toBe('0 / 20 天')
    expect(w.find('[data-testid="monitor-regime-fallback-flag"]').exists()).toBe(false)
    expect(w.find('[data-testid="monitor-regime-dominant"]').text()).toContain('横盘')
    expect(w.find('[data-testid="monitor-regime-dominant"]').text()).toContain('中波动')
    expect(w.find('[data-testid="monitor-drift-state"]').text()).toBe('已对照，未检测到漂移')
    expect(w.find('[data-testid="monitor-perf-sharpe"]').text()).toBe('0.10')
    expect(w.find('[data-testid="monitor-perf-winrate"]').text()).toBe('+45.00%')
    expect(w.find('[data-testid="monitor-perf-losses"]').text()).toBe('2')
  })

  it('证据链能点进去：面板上有证据入口（无坐标也如实标「无法回溯」）', async () => {
    const w = await render()

    const probe = w.find('[data-testid="ev-probe-trigger"]')
    expect(probe.exists()).toBe(true)
    expect(probe.attributes('aria-label')).toContain('监控结论')
  })
})

describe('MonitorPanel — 未评估态', () => {
  it('monitor_unavailable：显示「未评估」与原因，不画任何 0 值', async () => {
    const w = await render({
      status: 'monitor_unavailable',
      regime: undefined,
      drift: undefined,
      performance: undefined,
      unavailable: ['monitor_report_missing'],
    })

    expect(w.find('[data-testid="monitor-status"]').text()).toBe('未评估')
    const alert = w.find('[data-testid="monitor-unavailable"]')
    expect(alert.exists()).toBe(true)
    expect(alert.text()).toContain('未评估')
    expect(w.find('[data-testid="monitor-unavailable-reason"]').text()).toContain('还没收尾')
    // 「没算出来」不许落成数值：这些格子根本不该出现
    expect(w.find('[data-testid="monitor-regime-fallbacks"]').exists()).toBe(false)
    expect(w.find('[data-testid="monitor-perf-sharpe"]').exists()).toBe(false)
  })

  it('旧版读面只给 reason：照样按未评估显示，原因原样可见', async () => {
    const w = await render({
      status: 'monitor_unavailable',
      regime: undefined,
      drift: undefined,
      performance: undefined,
      reason: 'persisted_run_has_no_monitor_evidence',
      unavailable: undefined,
    })

    const reason = w.find('[data-testid="monitor-unavailable-reason"]')
    expect(reason.exists()).toBe(true)
    expect(reason.text()).toContain('没有监控证据')
  })

  it('未知原因码原样显示，不吞掉、不猜语义', async () => {
    const w = await render({
      status: 'monitor_unavailable',
      regime: undefined,
      drift: undefined,
      performance: undefined,
      unavailable: ['some_new_backend_code'],
    })

    expect(w.find('[data-testid="monitor-unavailable-reason"]').text()).toBe('some_new_backend_code')
  })
})

describe('MonitorPanel — 回退态', () => {
  it('regime.fallbacks > 0：回退天数与「退回默认值」的说明都可见', async () => {
    const w = await render({
      regime: { observations: 20, fallbacks: 11, dominant_trend: 'sideways' },
    })

    expect(w.find('[data-testid="monitor-regime-fallbacks"]').text()).toBe('11 / 20 天')
    expect(w.find('[data-testid="monitor-regime-fallback-flag"]').text()).toContain('回退 11 天')
    expect(w.find('[data-testid="monitor-regime-fallback-note"]').text()).toContain('默认值')
  })

  it('没有状态观测：回退天数写「未登记」，不写 0', async () => {
    const w = await render({
      regime: { observations: 0, fallbacks: 0 },
      performance: {
        observations: 0,
        rolling_sharpe: 0,
        max_drawdown: 0,
        win_rate: 0,
        consecutive_losses: 0,
      },
    })

    expect(w.find('[data-testid="monitor-regime-fallbacks"]').text()).toBe('未登记')
    expect(w.find('[data-testid="monitor-regime-observations"]').text()).toBe('未登记')
    expect(w.find('[data-testid="monitor-regime-dominant"]').text()).toBe('未登记')
    expect(w.find('[data-testid="monitor-perf-sharpe"]').text()).toBe('未登记')
    expect(w.find('[data-testid="monitor-perf-winrate"]').text()).toBe('未登记')
    expect(w.find('[data-testid="monitor-perf-observations"]').text()).toContain('未登记')
  })
})

describe('MonitorPanel — 对照态', () => {
  it('drift.available=false：写「未评估（两窗对照没跑成）」，不写「无漂移」', async () => {
    const w = await render({
      drift: { available: false, detected: false, statistic: 0 },
    })

    const state = w.find('[data-testid="monitor-drift-state"]')
    expect(state.text()).toContain('未评估')
    expect(state.text()).not.toContain('未检测到漂移')
    expect(w.find('[data-testid="monitor-drift-note"]').text()).toContain('没测')
  })

  it('检测到漂移：类型 / 严重度 / 统计量可见', async () => {
    const w = await render({
      drift: {
        available: true,
        detected: true,
        drift_type: 'degradation',
        severity: 'high',
        statistic: -4.2,
        message: 'mean shifted',
      },
    })

    const state = w.find('[data-testid="monitor-drift-state"]').text()
    expect(state).toContain('degradation')
    expect(state).toContain('high')
    expect(w.find('[data-testid="monitor-drift-note"]').text()).toContain('-4.20')
    expect(w.find('[data-testid="monitor-drift-note"]').text()).toContain('mean shifted')
  })
})

describe('MonitorPanel — 读面失败', () => {
  it('503：显示「暂不可用」且可重试，不画成一屏「未登记」的表', async () => {
    holder.get.mockRejectedValueOnce(new ApiError(503, '服务暂时不可用'))
    const w = mount(MonitorPanel, { props: { runId: 'bt-1' } })
    await flushPromises()

    expect(w.find('[data-testid="monitor-error"]').text()).toContain('暂不可用')
    expect(w.find('[data-testid="monitor-regime-fallbacks"]').exists()).toBe(false)

    holder.get.mockResolvedValue(healthy())
    await w.find('[data-testid="monitor-retry"]').trigger('click')
    await flushPromises()

    expect(w.find('[data-testid="monitor-error"]').exists()).toBe(false)
    expect(w.find('[data-testid="monitor-regime-fallbacks"]').exists()).toBe(true)
  })

  it('404：说「找不到这次运行」，不给无意义的重试按钮', async () => {
    holder.get.mockRejectedValueOnce(new ApiError(404, 'backtest not found'))
    const w = mount(MonitorPanel, { props: { runId: 'bt-missing' } })
    await flushPromises()

    expect(w.find('[data-testid="monitor-error"]').text()).toContain('找不到这次运行')
    expect(w.find('[data-testid="monitor-retry"]').exists()).toBe(false)
  })

  it('runId 为空：不请求读面', async () => {
    const w = mount(MonitorPanel, { props: { runId: null } })
    await flushPromises()

    expect(holder.get).not.toHaveBeenCalled()
    expect(w.find('[data-testid="monitor-loading"]').exists()).toBe(false)
  })
})
