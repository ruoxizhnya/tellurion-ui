<template>
  <n-card size="small" title="数据集快照" class="ds-panel" data-testid="dataset-snapshot-panel">
    <p class="ds-lead">
      这次运行用的数据集，由 core 反代 data 的 <code>GET /datasets/{hash}</code>（读面
      <code>GET /api/datasets/{hash}</code>）。<code>fallback_state</code> 是 core 派生的显式三态，
      不由前端按字段缺省推断。
    </p>

    <!-- 快照载荷含完整 bars，可能很大：不做自动读取，用户显式发起 -->
    <div v-if="state === 'idle'" class="ds-idle" data-testid="ds-idle">
      <n-text depth="3">快照载荷含完整 bars，按需读取。</n-text>
      <n-button size="small" secondary data-testid="ds-load" @click="load">查询快照状态</n-button>
    </div>

    <n-text v-else-if="state === 'loading'" depth="3" data-testid="ds-loading">读取快照…</n-text>

    <div v-else-if="errorView" class="ds-error" data-testid="ds-error">
      <n-alert :type="errorView.type" :title="errorView.title" data-testid="ds-error-alert">
        {{ errorView.detail }}
      </n-alert>
      <n-button
        v-if="errorView.retryable"
        size="small"
        class="ds-retry"
        data-testid="ds-retry"
        @click="load"
      >
        重试
      </n-button>
    </div>

    <template v-else-if="snapshot">
        <!-- 三态互斥：三种显示不许互相顶替；source_uncovered 不是 none -->
        <div class="ds-state" data-testid="ds-fallback-state">
          <template v-if="snapshot.fallback_state === 'none'">
            <div class="ds-state-row" data-testid="ds-fallback-none">
              <n-tag type="success" size="small" :bordered="false">没有回退</n-tag>
              <span class="ds-state-note">请求的 hash 原样返回，服务的就是这份快照。</span>
            </div>
          </template>

          <template v-else-if="snapshot.fallback_state === 'previous'">
            <div class="ds-state-row" data-testid="ds-fallback-previous">
              <n-tag type="warning" size="small" :bordered="false">已回退到上一快照</n-tag>
              <span class="ds-state-note">
                请求的 hash 未通过自证，服务的是同口径的上一份快照。
              </span>
            </div>
            <div class="ds-row">
              <span class="ds-label">回退来源（fallback_from）</span>
              <span class="ds-value ds-mono" data-testid="ds-fallback-from">{{ snapshot.fallback_from }}</span>
            </div>
          </template>

          <template v-else>
            <div class="ds-state-row ds-state-uncovered" data-testid="ds-fallback-source-uncovered">
              <n-tag type="error" size="small" :bordered="false">回退了，但来源未覆盖</n-tag>
              <span class="ds-state-note">
                上游没有给出 <code>fallback_from</code>：这是独立状态，<b>不等于</b>「没有回退」，
                也不替它编一个来源 hash。
              </span>
            </div>
          </template>
        </div>

        <div class="ds-grid">
          <div class="ds-row">
            <span class="ds-label">请求 hash</span>
            <span class="ds-value ds-mono" :title="hash" data-testid="ds-hash-requested">{{ short(hash) }}</span>
          </div>

          <div class="ds-row">
            <span class="ds-label">实际返回 hash</span>
            <span class="ds-value ds-mono" :title="snapshot.hash" data-testid="ds-hash-served">{{ short(snapshot.hash) }}</span>
          </div>

          <div class="ds-row">
            <span class="ds-label">数据版本</span>
            <span class="ds-value" data-testid="ds-data-version">{{ dataVersionText }}</span>
          </div>

          <div class="ds-row">
            <span class="ds-label">快照区间</span>
            <span class="ds-value" data-testid="ds-window">{{ windowText }}</span>
          </div>

          <div class="ds-row">
            <span class="ds-label">复权口径</span>
            <span class="ds-value" data-testid="ds-adjustment">{{ metadata.adjustment_basis || '未登记' }}</span>
          </div>

          <div class="ds-row">
            <span class="ds-label">标的 / OHLCV</span>
            <span class="ds-value" data-testid="ds-bars">{{ barsText }}</span>
          </div>

          <div class="ds-row">
            <span class="ds-label">内容指纹</span>
            <span class="ds-value ds-mono" :title="snapshot.digest" data-testid="ds-digest">{{ short(snapshot.digest) || '未登记' }}</span>
          </div>

          <div class="ds-row">
            <span class="ds-label">as_of</span>
            <span class="ds-value" data-testid="ds-as-of">{{ snapshot.metadata?.as_of || '未登记' }}</span>
          </div>
        </div>
    </template>
  </n-card>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NAlert, NButton, NCard, NTag, NText } from 'naive-ui'
import { ApiError } from '@/api/client'
import { getDatasetSnapshot, type DatasetSnapshot } from '@/api/datasets'

/**
 * W6 回退腿：数据集快照的显式回退状态（`CORE-V2-DATASET-SNAPSHOT-READ`）。
 *
 * 三条口径不能在前端改掉：
 * 1. `fallback_state` 三态互斥且各有独立显示 —— `source_uncovered`（回退了但来源
 *    未覆盖）**不得**借用 `none` 的样式或文案，也不许替它编 `fallback_from`；
 * 2. `502 dataset_snapshot_contract_invalid` 是「快照契约不合法」，不是空数据、
 *    也不是「没有回退」——读面失败要说成失败；
 * 3. 快照载荷含完整 bars（可能很大），只在用户显式点击后读取，不随页面自动打。
 */
const props = defineProps<{ hash: string }>()

const state = ref<'idle' | 'loading' | 'loaded'>('idle')
const snapshot = ref<DatasetSnapshot | null>(null)
const error = ref<unknown>(null)

interface ErrorView {
  title: string
  detail: string
  type: 'error' | 'warning' | 'info'
  retryable: boolean
}

function classifyError(e: unknown): ErrorView {
  if (e instanceof ApiError) {
    const code = typeof e.body?.code === 'string' ? e.body.code : ''
    if (e.status === 502 && code === 'dataset_snapshot_contract_invalid') {
      return {
        title: '快照契约不合法',
        detail:
          '上游 200 没有给出显式的 fallback 状态，core 拒绝用零值冒充「没有回退」——' +
          '这是读面失败，不是「没有回退」。',
        type: 'error',
        retryable: true,
      }
    }
    if (e.status === 404 && (code === 'snapshot_not_found' || !code)) {
      return {
        title: '没有这个快照',
        detail: '快照库里没有这个 hash；data 不会回退到别的快照。',
        type: 'warning',
        retryable: false,
      }
    }
    if (e.status === 500 && code === 'snapshot_frozen') {
      return {
        title: '快照冻结',
        detail: '同口径候选快照全不可用（snapshot_frozen）——这是数据侧告警，前端补不齐。',
        type: 'error',
        retryable: false,
      }
    }
    if (e.status >= 500) {
      return {
        title: '快照读面暂不可用',
        detail: `反代这次没答上来（${e.status}）。这不代表没有快照，只是这次没读到。`,
        type: 'warning',
        retryable: true,
      }
    }
    return { title: '读取快照失败', detail: e.message, type: 'error', retryable: true }
  }
  return {
    title: '快照读面暂不可用',
    detail: '没连上读面。这不代表没有快照，只是这次没读到。',
    type: 'warning',
    retryable: true,
  }
}

const errorView = computed(() => (error.value ? classifyError(error.value) : null))

const metadata = computed(() => snapshot.value?.metadata ?? {})

const dataVersionText = computed(() => {
  const v = metadata.value.data_version
  return typeof v === 'string' && v.trim() ? v.trim() : '未登记'
})

const windowText = computed(() => {
  const start = metadata.value.window_start
  const end = metadata.value.window_end
  if (!start || !end) return '未登记'
  return `${String(start).slice(0, 10)} → ${String(end).slice(0, 10)}`
})

const barsText = computed(() => {
  const bars = snapshot.value?.bars
  if (!bars) return '未登记'
  const symbols = Object.keys(bars).length
  const rows = Object.values(bars).reduce((sum, series) => sum + (Array.isArray(series) ? series.length : 0), 0)
  return `${symbols} 个标的 / ${rows.toLocaleString('zh-CN')} 条`
})

/** 长 hash 截断显示（完整值进 title） */
function short(h: string | null | undefined): string {
  if (!h) return ''
  return h.length > 16 ? `${h.slice(0, 12)}…` : h
}

async function load() {
  const h = props.hash
  if (!h) return
  state.value = 'loading'
  error.value = null
  try {
    snapshot.value = await getDatasetSnapshot(h)
    state.value = 'loaded'
  } catch (e: unknown) {
    snapshot.value = null
    error.value = e
    state.value = 'loaded'
  }
}

// 换了一次运行就回到「未读取」：不许把 A 的快照状态挂在 B 的 hash 下
watch(
  () => props.hash,
  () => {
    snapshot.value = null
    error.value = null
    state.value = 'idle'
  },
)
</script>

<style scoped>
.ds-lead {
  margin: 0 0 10px;
  font-size: 12px;
  color: var(--q-text3);
}

.ds-lead code {
  font-family: var(--q-mono);
  font-size: 11px;
}

.ds-idle {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: var(--q-text3);
}

.ds-error {
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: flex-start;
}

.ds-state {
  margin-bottom: 10px;
}

.ds-state-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}

/* source_uncovered 用独立描边，避免被读成「没有回退」的绿色成功态 */
.ds-state-uncovered {
  padding: 4px 6px;
  border-left: 2px solid var(--q-danger);
  border-radius: var(--q-radius-xs);
}

.ds-state-note {
  font-size: 11px;
  color: var(--q-text3);
}

.ds-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 8px 16px;
}

.ds-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ds-label {
  font-size: 11px;
  color: var(--q-text3);
}

.ds-value {
  font-size: 12px;
  color: var(--q-text);
  font-variant-numeric: tabular-nums;
}

.ds-mono {
  font-family: var(--q-mono);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
