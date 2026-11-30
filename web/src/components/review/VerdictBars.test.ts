import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import VerdictBars from './VerdictBars.vue'
import type { Verdict } from '@/api/explore'

function verdict(over: Partial<Verdict> = {}): Verdict {
  return {
    dimensions: {
      statistical: 0.8,
      economic: 0.6,
      robustness: 0.55,
      bias: 0.7,
      redundancy: 0.65,
      causal: 0.9,
    },
    probability: 0.55,
    geometric_mean: 0.69,
    blocking: 0,
    challenges: [],
    ...over,
  }
}

describe('VerdictBars（A-14 断言 1）', () => {
  it('六维按 DIMENSION_ORDER 固定顺序渲染，每维显示 assessed 值', () => {
    const w = mount(VerdictBars, { props: { verdict: verdict() } })

    const rows = w.findAll('[data-testid^="verdict-row-"]')
    expect(rows).toHaveLength(6)
    expect(rows.map((r) => r.attributes('data-testid'))).toEqual([
      'verdict-row-statistical',
      'verdict-row-economic',
      'verdict-row-robustness',
      'verdict-row-bias',
      'verdict-row-redundancy',
      'verdict-row-causal',
    ])
    expect(w.find('[data-testid="verdict-value-statistical"]').text()).toBe('0.80')
    // 全评估时不出现否决提示
    expect(w.find('[data-testid="verdict-veto"]').exists()).toBe(false)
  })

  it('unassessed 维显式标「未评估」，不画成 0 分（不渲染填充条）', () => {
    const w = mount(VerdictBars, {
      props: {
        verdict: verdict({
          // 契约上二者不该冲突；真冲突时按未评估处理
          dimensions: { statistical: 0.8, economic: 0.6, robustness: 0.9 },
          unassessed: ['robustness', 'bias', 'redundancy', 'causal'],
        }),
      },
    })

    expect(w.find('[data-testid="verdict-unassessed-robustness"]').text()).toBe('未评估')
    expect(w.find('[data-testid="verdict-value-robustness"]').text()).toBe('—')
    // 关键反例：绝不出现 0% 宽的填充条
    expect(w.find('[data-testid="verdict-fill-robustness"]').exists()).toBe(false)
    expect(w.find('[data-testid="verdict-veto"]').exists()).toBe(true)
  })

  it('六维全未评估时六行都是「未评估」并给出否决提示', () => {
    const w = mount(VerdictBars, {
      props: {
        verdict: verdict({
          dimensions: {},
          unassessed: ['statistical', 'economic', 'robustness', 'bias', 'redundancy', 'causal'],
        }),
      },
    })

    expect(w.findAll('[data-testid^="verdict-unassessed-"]')).toHaveLength(6)
    expect(w.findAll('[data-testid^="verdict-fill-"]')).toHaveLength(0)
    expect(w.find('[data-testid="verdict-veto"]').exists()).toBe(true)
  })

  it('verdict 缺席（失败尝试）时整块不渲染', () => {
    const w = mount(VerdictBars, { props: { verdict: null } })
    expect(w.find('[data-testid="verdict-bars"]').exists()).toBe(false)
  })
})

describe('VerdictBars（UI-V2-P1A-ENV-FAILURE-COLUMN）', () => {
  it('环境失败 > 0：单列计数 + 有效试验数，结论写「验证不完整」而不是通过', () => {
    const w = mount(VerdictBars, {
      props: { verdict: verdict(), numTrials: 10, failedTrials: 3 },
    })

    expect(w.find('[data-testid="verdict-env-failed"]').text()).toContain('3')
    expect(w.find('[data-testid="verdict-effective"]').text()).toContain('7')
    expect(w.find('[data-testid="verdict-incomplete"]').text()).toBe('验证不完整')

    // 「环境失败」不是「策略失败」，更不是通过 —— 这三个词不得混用
    const text = w.text()
    expect(text).not.toContain('已验证通过')
    expect(text).not.toContain('通过')
  })

  it('环境失败计数缺失：显式写「未登记」，不拿 0 冒充已知值', () => {
    const w = mount(VerdictBars, { props: { verdict: verdict(), numTrials: 10 } })

    const env = w.find('[data-testid="verdict-env-failed"]')
    expect(env.exists()).toBe(true)
    expect(env.text()).toContain('未登记')
    expect(env.text()).not.toContain('0')
    // 分子未知时，有效试验数也不许算（10 − 猜的失败数 是编出来的）
    expect(w.find('[data-testid="verdict-effective"]').text()).toContain('未登记')
    expect(w.find('[data-testid="verdict-incomplete"]').exists()).toBe(false)
  })

  it('无 verdict：显示「无验证记录」，不画六维条也不写 0', () => {
    const w = mount(VerdictBars, { props: { verdict: null } })

    const empty = w.find('[data-testid="verdict-no-record"]')
    expect(empty.exists()).toBe(true)
    expect(empty.text()).toContain('无验证记录')
    expect(w.findAll('[data-testid^="verdict-fill-"]')).toHaveLength(0)
    expect(w.text()).not.toContain('0.00')
  })

  it('有环境失败时未评估维仍否决：两者互不抵消', () => {
    const w = mount(VerdictBars, {
      props: {
        verdict: verdict({
          dimensions: { statistical: 0.8, economic: 0.6, robustness: 0.9 },
          unassessed: ['robustness', 'bias', 'redundancy', 'causal'],
        }),
        numTrials: 6,
        failedTrials: 2,
      },
    })

    expect(w.find('[data-testid="verdict-veto"]').exists()).toBe(true)
    expect(w.find('[data-testid="verdict-incomplete"]').exists()).toBe(true)
  })
})
