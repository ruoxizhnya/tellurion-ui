// ParamLockPanel.test.ts —— 锁定只能由用户显式给出：
//   - 没填齐就点保存 ⇒ 点名缺什么，且**不写档案**（不制造「已锁定」假象）；
//   - 填齐后保存 ⇒ 显示三键口径与保存时间（锁的是哪一版口径）。
//
// 破坏腿：把 save() 里的 missingLockKeys 校验删掉（空表单也能保存）⇒ 红。

import { describe, it, expect, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { NSelect } from 'naive-ui'
import ParamLockPanel from './ParamLockPanel.vue'
import { useParamLock } from '@/composables/useParamLock'
import { LOCK_STORAGE_KEY, loadLockProfile } from '@/utils/paramLock'

beforeEach(() => {
  localStorage.clear()
  useParamLock().clear()
})

async function fillNumber(wrapper: ReturnType<typeof mount>, testid: string, value: string) {
  const input = wrapper.find(`[data-testid="${testid}"] input`)
  await input.setValue(value)
  await input.trigger('blur')
  await flushPromises()
}

async function fillAll(wrapper: ReturnType<typeof mount>) {
  wrapper.findComponent(NSelect).vm.$emit('update:value', 'next_open')
  await flushPromises()
  await fillNumber(wrapper, 'lock-slippage', '0.001')
  await fillNumber(wrapper, 'lock-commission', '0.0003')
}

describe('ParamLockPanel.vue', () => {
  it('没填齐就保存 ⇒ 点名缺的三键，且不写档案', async () => {
    const wrapper = mount(ParamLockPanel)
    await flushPromises()

    await wrapper.find('[data-testid="lock-save"]').trigger('click')
    await flushPromises()

    const missing = wrapper.find('[data-testid="lock-missing"]')
    expect(missing.exists()).toBe(true)
    expect(missing.text()).toContain('fill_timing')
    expect(missing.text()).toContain('slippage_rate')
    expect(missing.text()).toContain('commission_rate')
    expect(localStorage.getItem(LOCK_STORAGE_KEY)).toBeNull()
    expect(wrapper.find('[data-testid="lock-tag"]').exists()).toBe(false)
  })

  it('填齐三键保存 ⇒ 显示已锁定、口径值与保存时间', async () => {
    const wrapper = mount(ParamLockPanel)
    await flushPromises()
    await fillAll(wrapper)

    await wrapper.find('[data-testid="lock-save"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="lock-tag"]').text()).toBe('已锁定')
    const values = wrapper.find('[data-testid="lock-values"]').text()
    expect(values).toContain('next_open')
    expect(values).toContain('0.001')
    expect(values).toContain('0.0003')
    expect(wrapper.find('[data-testid="lock-saved-at"]').text()).toContain('口径档案保存于')
    expect(loadLockProfile()?.params).toEqual({
      fill_timing: 'next_open',
      slippage_rate: 0.001,
      commission_rate: 0.0003,
    })
  })

  it('清除锁定 ⇒ 回到未锁定编辑器', async () => {
    const wrapper = mount(ParamLockPanel)
    await flushPromises()
    await fillAll(wrapper)
    await wrapper.find('[data-testid="lock-save"]').trigger('click')
    await flushPromises()

    await wrapper.find('[data-testid="lock-clear"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="lock-tag"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="lock-save"]').exists()).toBe(true)
    expect(loadLockProfile()).toBeNull()
  })
})
