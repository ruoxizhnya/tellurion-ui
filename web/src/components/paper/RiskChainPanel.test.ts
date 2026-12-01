import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import RiskChainPanel from './RiskChainPanel.vue'
import type { GateAssessment, RiskChainReport } from '@/api/execution'

/**
 * 闸门链面板的判据：
 *   - 未评估既不是通过也不是拒绝（映射错 ⇒ 红）；
 *   - 总体结论独立成条且排在明细之前（塞进明细 ⇒ 红）；
 *   - 读不到 ≠ 没有 ≠ 通过（缺席不补默认值）。
 */

const GATE_ORDER: GateAssessment[] = [
  {
    gate: 'freshness',
    class: 'veto',
    position: 0,
    status: 'not_evaluated',
    reason: '手工单没有预测输入，也没有行情时戳取数口',
  },
  {
    gate: 'breaker',
    class: 'veto',
    position: 1,
    status: 'not_evaluated',
    reason: '手工单没有熔断接管触发源',
  },
  {
    gate: 'cooldown',
    class: 'veto',
    position: 2,
    status: 'not_evaluated',
    reason: '手工单没有冷静期所需的事件源',
  },
  {
    gate: 'turnover',
    class: 'veto',
    position: 3,
    status: 'not_evaluated',
    reason: '手工单没有日度换手预算输入',
  },
  {
    gate: 'bounds',
    class: 'veto',
    position: 4,
    status: 'not_evaluated',
    reason: '手工单没有参数包，无边界可裁',
  },
  {
    gate: 'liquidity',
    class: 'clip',
    position: 5,
    status: 'not_evaluated',
    reason: '手工单没有 ADT 读数',
  },
]

function manualReport(overrides: Partial<RiskChainReport> = {}): RiskChainReport {
  return {
    preset: 'manual_order',
    verdict: 'not_adjudicated',
    summary: '本次订单未经任何风控闸门裁决（来源 manual_order：6 道门全部未评估）',
    gate_order_version: 'gate-order-v1',
    gate_order_hash: 'ab3784f0c1e2d3a4b5c6d7e8f90123456789abcdef0123456789abcdef012345',
    evaluated: 0,
    not_evaluated: 6,
    gates: GATE_ORDER,
    ...overrides,
  }
}

function mountPanel(report?: RiskChainReport | null) {
  return mount(RiskChainPanel, { props: { report } })
}

describe('RiskChainPanel — 未评估是第三态', () => {
  it('六门全未评估：逐门写「未评估」，整块不出现「通过」字样', () => {
    const w = mountPanel(manualReport())

    for (let i = 0; i < GATE_ORDER.length; i += 1) {
      const status = w.find(`[data-testid="risk-chain-gate-status-${i}"]`)
      expect(status.exists()).toBe(true)
      expect(status.text()).toBe('未评估')
      expect(w.find(`[data-testid="risk-chain-gate-${i}"]`).attributes('data-gate-status')).toBe(
        'not-evaluated',
      )
    }
    // 未评估若被渲染成通过，这句立刻红
    expect(w.text()).not.toContain('通过')
  })

  it('三态各自独立：通过 / 拒绝 / 未评估 三种文案与三种状态键互不顶替', () => {
    const w = mountPanel(
      manualReport({
        verdict: 'rejected',
        summary: '订单被 freshness 闸门拒绝',
        evaluated: 2,
        not_evaluated: 4,
        gates: [
          { gate: 'freshness', class: 'veto', position: 0, status: 'pass' },
          { gate: 'breaker', class: 'veto', position: 1, status: 'reject', reason: '熔断接管中' },
          {
            gate: 'cooldown',
            class: 'veto',
            position: 2,
            status: 'not_evaluated',
            reason: '无事件源',
          },
        ],
      }),
    )

    expect(w.find('[data-testid="risk-chain-gate-status-0"]').text()).toBe('通过')
    expect(w.find('[data-testid="risk-chain-gate-status-1"]').text()).toBe('拒绝')
    expect(w.find('[data-testid="risk-chain-gate-status-2"]').text()).toBe('未评估')

    const keys = [0, 1, 2].map((i) =>
      w.find(`[data-testid="risk-chain-gate-${i}"]`).attributes('data-gate-status'),
    )
    expect(new Set(keys).size).toBe(3)
  })

  it('未知状态不借用任何判定文案，写「读不到」', () => {
    const w = mountPanel(
      manualReport({
        gates: [
          {
            gate: 'bounds',
            class: 'veto',
            position: 0,
            status: 'skipped' as never,
            reason: '契约里没有这个取值',
          },
        ],
      }),
    )

    const status = w.find('[data-testid="risk-chain-gate-status-0"]').text()
    expect(status).toBe('读不到')
    expect(status).not.toBe('通过')
    expect(status).not.toBe('拒绝')
  })

  it('原因缺失：reject / not_evaluated 写「读不到」，pass 写「—」（本来就可以没有原因）', () => {
    const w = mountPanel(
      manualReport({
        gates: [
          { gate: 'freshness', class: 'veto', position: 0, status: 'pass' },
          { gate: 'breaker', class: 'veto', position: 1, status: 'reject' },
          { gate: 'cooldown', class: 'veto', position: 2, status: 'not_evaluated' },
        ],
      }),
    )

    expect(w.find('[data-testid="risk-chain-gate-reason-0"]').text()).toBe('—')
    expect(w.find('[data-testid="risk-chain-gate-reason-1"]').text()).toBe('读不到')
    expect(w.find('[data-testid="risk-chain-gate-reason-2"]').text()).toBe('读不到')
  })
})

describe('RiskChainPanel — 总体结论必须显眼且不在明细里', () => {
  it('总体结论独立成条，排在明细表之前，且不在明细表内部', () => {
    const w = mountPanel(manualReport())

    const verdict = w.find('[data-testid="risk-chain-verdict"]')
    const gates = w.find('[data-testid="risk-chain-gates"]')
    expect(verdict.exists()).toBe(true)
    expect(gates.exists()).toBe(true)
    // 塞进明细表 ⇒ 这两句红
    expect(gates.element.contains(verdict.element)).toBe(false)
    expect(gates.text()).not.toContain('本次订单未经任何风控闸门裁决')

    // 文档顺序：结论条先于明细表
    const html = w.html()
    expect(html.indexOf('risk-chain-verdict')).toBeLessThan(html.indexOf('risk-chain-gates'))
  })

  it('not_adjudicated：结论条用自己的措辞与独立色调，summary 原样来自 core', () => {
    const w = mountPanel(manualReport())

    expect(w.find('[data-testid="risk-chain-verdict-label"]').text()).toBe('未经任何风控闸门裁决')
    expect(w.find('[data-testid="risk-chain-summary"]').text()).toContain(
      '本次订单未经任何风控闸门裁决',
    )
    expect(
      w.find('[data-testid="risk-chain-verdict"]').classes().join(' '),
    ).toContain('rc-verdict--not-adjudicated')
  })

  it('verdict 缺失：结论写「读不到」，即使六门全是 pass 也不从 gates 反推', () => {
    const report = manualReport({
      gates: GATE_ORDER.map((g) => ({ ...g, status: 'pass' as const, reason: undefined })),
    })
    delete (report as Partial<RiskChainReport>).verdict
    delete (report as Partial<RiskChainReport>).summary

    const w = mountPanel(report)

    expect(w.find('[data-testid="risk-chain-verdict-label"]').text()).toBe('读不到')
    expect(w.find('[data-testid="risk-chain-summary"]').text()).toBe('读不到')
    // 明细里确实有「通过」，但结论条不允许跟着变成「通过」
    expect(w.find('[data-testid="risk-chain-verdict"]').text()).not.toContain('通过')
  })

  it('verdict 取值未知：写「读不到」，不猜语义', () => {
    const w = mountPanel(manualReport({ verdict: 'passed' as never }))

    expect(w.find('[data-testid="risk-chain-verdict-label"]').text()).toBe('读不到')
    expect(w.find('[data-testid="risk-chain-verdict"]').classes().join(' ')).toContain(
      'rc-verdict--unknown',
    )
  })
})

describe('RiskChainPanel — 读不到 ≠ 没有', () => {
  it('响应未带 risk_chain：写「读不到」，既不画明细也不画成通过', () => {
    for (const report of [null, undefined]) {
      const w = mountPanel(report)

      expect(w.find('[data-testid="risk-chain-unavailable"]').exists()).toBe(true)
      expect(w.find('[data-testid="risk-chain-gates"]').exists()).toBe(false)
      expect(w.find('[data-testid="risk-chain-verdict"]').exists()).toBe(false)
      const text = w.text()
      expect(text).toContain('读不到')
      expect(text).toContain('不等于「没有风控闸门」')
      // 不出现任何判定芯片（文案里那句「不等于『全部通过』」不算判定）
      expect(w.findAll('.rc-status').length).toBe(0)
      expect(text).not.toContain('已裁决')
    }
  })

  it('gates 缺席与 gates 为空是两件事', () => {
    const missing = manualReport()
    delete (missing as Partial<RiskChainReport>).gates
    const wMissing = mountPanel(missing)
    expect(wMissing.find('[data-testid="risk-chain-gates-unavailable"]').exists()).toBe(true)
    expect(wMissing.find('[data-testid="risk-chain-gates-empty"]').exists()).toBe(false)

    const wEmpty = mountPanel(manualReport({ gates: [] }))
    expect(wEmpty.find('[data-testid="risk-chain-gates-empty"]').exists()).toBe(true)
    expect(wEmpty.find('[data-testid="risk-chain-gates-unavailable"]').exists()).toBe(false)
  })

  it('身份 / 计数字段缺失写「读不到」，0 保留为 0', () => {
    const report = manualReport({ gate_order_hash: '', evaluated: 0, not_evaluated: 0 })
    delete (report as Partial<RiskChainReport>).gate_order_version
    delete (report as Partial<RiskChainReport>).preset

    const w = mountPanel(report)

    expect(w.find('[data-testid="risk-chain-preset"]').text()).toBe('读不到')
    expect(w.find('[data-testid="risk-chain-gate-order-version"]').text()).toBe('读不到')
    expect(w.find('[data-testid="risk-chain-gate-order-hash"]').text()).toBe('读不到')
    expect(w.find('[data-testid="risk-chain-evaluated"]').text()).toBe('0')
    expect(w.find('[data-testid="risk-chain-not-evaluated"]').text()).toBe('0')
  })

  it('身份与计数原样来自 core（顺序身份可审计）', () => {
    const w = mountPanel(manualReport())

    expect(w.find('[data-testid="risk-chain-preset"]').text()).toBe('manual_order')
    expect(w.find('[data-testid="risk-chain-gate-order-version"]').text()).toBe('gate-order-v1')
    expect(w.find('[data-testid="risk-chain-gate-order-hash"]').text()).toBe(
      'ab3784f0c1e2d3a4b5c6d7e8f90123456789abcdef0123456789abcdef012345',
    )
    expect(w.find('[data-testid="risk-chain-not-evaluated"]').text()).toBe('6')
  })
})
