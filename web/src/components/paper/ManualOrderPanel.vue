<template>
  <n-card title="手动下单（纸面 / Mock）" embedded data-testid="manual-order-panel">
    <!--
      提交前就告知：这条路径今天没有风控在判。
      依据是 core 的现行口径（ADR-046 修订 2026-12-01 §5），不是前端从响应推的：
      手工单 `manual_order` 适用闸门集为空，六道门全部落「未评估」。
      补触发源的前置单：CORE-V2-W5-V42-MANUAL-ORDER-SOURCES。
    -->
    <n-alert
      type="warning"
      :bordered="false"
      class="preflight"
      data-testid="manual-order-preflight"
    >
      按 core 现行口径：手工单（<code>manual_order</code>）的适用闸门集为空 —— 提交后六道门都会是
      「未评估」，<strong>本次订单不会经过任何风控闸门裁决</strong>。补触发源的前置单是
      <code>CORE-V2-W5-V42-MANUAL-ORDER-SOURCES</code>；实际结论以响应里的
      <code>risk_chain</code> 为准。
    </n-alert>

    <div class="order-form">
      <n-form-item label="标的" :show-feedback="false">
        <n-input
          v-model:value="form.symbol"
          placeholder="如 600000.SH"
          data-testid="manual-order-symbol"
        />
      </n-form-item>
      <n-form-item label="方向" :show-feedback="false">
        <n-select
          v-model:value="form.side"
          :options="sideOptions"
          data-testid="manual-order-side"
        />
      </n-form-item>
      <n-form-item label="类型" :show-feedback="false">
        <n-select
          v-model:value="form.type"
          :options="typeOptions"
          data-testid="manual-order-type"
        />
      </n-form-item>
      <n-form-item label="数量" :show-feedback="false">
        <n-input-number
          v-model:value="form.quantity"
          :min="1"
          :show-button="false"
          placeholder="股数"
          data-testid="manual-order-quantity"
        />
      </n-form-item>
      <n-form-item label="价格" :show-feedback="false">
        <n-input-number
          v-model:value="form.price"
          :min="0"
          :show-button="false"
          placeholder="可选"
          data-testid="manual-order-price"
        />
      </n-form-item>
      <n-button
        type="primary"
        :loading="submitting"
        :disabled="!canSubmit"
        data-testid="manual-order-submit"
        @click="submit"
      >
        提交纸面订单
      </n-button>
    </div>

    <p class="hint">
      走 <code>POST /api/execution/orders</code>（MockTrader），要求角色 trader / admin；
      写请求不自动重试，失败原话照实显示。
    </p>

    <n-alert
      v-if="submitError"
      type="error"
      closable
      data-testid="manual-order-error"
      @close="submitError = ''"
    >
      {{ submitError }}
    </n-alert>

    <div v-if="last" class="order-result" data-testid="manual-order-result">
      <p class="order-result-line">
        订单 <code>{{ last.order_id }}</code> · 状态 {{ last.status }}
      </p>
      <!-- risk_chain 缺席 => 面板写「读不到」，不在这里补一个结论 -->
      <RiskChainPanel :report="last.risk_chain ?? null" />
    </div>
  </n-card>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import {
  NAlert,
  NButton,
  NCard,
  NFormItem,
  NInput,
  NInputNumber,
  NSelect,
} from 'naive-ui'
import RiskChainPanel from './RiskChainPanel.vue'
import { createOrder, type CreateOrderRequest, type CreateOrderResponse } from '@/api/execution'

/**
 * 纸面下单入口：把 `POST /api/execution/orders` 的 201（含 `risk_chain`）接到屏幕上。
 *
 * 为什么不在这里判风控：结论只有 core 能给（`verdict` / `summary` 同源）。
 * 本组件只做两件事 —— 提交请求、把响应原样交给闸门链面板。
 */
const emit = defineEmits<{ submitted: [order: CreateOrderResponse] }>()

const sideOptions = [
  { label: '多', value: 'long' },
  { label: '空', value: 'short' },
  { label: '平', value: 'close' },
]

const typeOptions = [
  { label: '市价', value: 'market' },
  { label: '限价', value: 'limit' },
  { label: '止损', value: 'stop' },
  { label: '跟踪', value: 'trailing' },
]

const form = reactive<{
  symbol: string
  side: CreateOrderRequest['side']
  type: NonNullable<CreateOrderRequest['type']>
  quantity: number | null
  price: number | null
}>({
  symbol: '',
  side: 'long',
  type: 'market',
  quantity: null,
  price: null,
})

const submitting = ref(false)
const submitError = ref('')
const last = ref<CreateOrderResponse | null>(null)

const canSubmit = computed(
  () => form.symbol.trim() !== '' && form.quantity !== null && form.quantity > 0,
)

async function submit() {
  if (!canSubmit.value || submitting.value) return
  submitting.value = true
  submitError.value = ''
  try {
    const req: CreateOrderRequest = {
      symbol: form.symbol.trim(),
      side: form.side,
      type: form.type,
      quantity: form.quantity as number,
    }
    // 价格可空：不填就不发这个键，不拿 0 代替「没填」
    if (form.price !== null) req.price = form.price
    last.value = await createOrder(req)
    emit('submitted', last.value)
  } catch (e: unknown) {
    submitError.value = e instanceof Error ? e.message : String(e)
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.preflight {
  margin-bottom: 12px;
}
.order-form {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: flex-end;
}
.order-form :deep(.n-form-item) {
  margin-bottom: 0;
}
.hint {
  margin: 10px 0 0;
  font-size: 11px;
  color: var(--q-text3);
  line-height: 1.5;
}
.order-result {
  margin-top: 12px;
}
.order-result-line {
  margin: 0;
  font-size: 12px;
  color: var(--q-text2);
}
</style>
