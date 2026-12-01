<template>
  <n-card
    size="small"
    title="V1 基线状态（只读）"
    class="champion-baseline"
    data-testid="champion-baseline-panel"
  >
    <p class="champion-lead">
      读 <code>GET /api/champion/freeze</code>。读不到 ≠ 没有：503 只说明这次没问到，
      不代表「未冻结」；「未冻结」也不等于基线已验收通过。
    </p>

    <n-text v-if="loading" depth="3" data-testid="champion-freeze-loading">读取 V1 冻结状态…</n-text>

    <n-alert
      v-else-if="contractError"
      type="warning"
      title="读面不合规，状态不可判定"
      data-testid="champion-freeze-contract-error"
    >
      {{ contractError }}
    </n-alert>

    <div v-else-if="errorView" class="champion-error" data-testid="champion-freeze-error">
      <n-alert :type="errorView.type" :title="errorView.title">{{ errorView.detail }}</n-alert>
      <n-button
        v-if="errorView.retryable"
        size="small"
        class="champion-retry"
        data-testid="champion-freeze-retry"
        @click="load"
      >
        重试
      </n-button>
    </div>

    <template v-else-if="state">
      <div class="champion-head">
        <n-tag
          :type="frozen ? 'success' : 'warning'"
          size="small"
          :bordered="false"
          data-testid="champion-freeze-status"
        >
          {{ frozen ? '已冻结' : '未冻结' }}
        </n-tag>
        <n-text depth="3" class="champion-head-note" data-testid="champion-freeze-head-note">
          {{ headNote }}
        </n-text>
      </div>

      <n-alert
        v-if="!frozen"
        type="info"
        title="日志判定未冻结"
        data-testid="champion-freeze-unfrozen"
      >
        {{ explainText }}
      </n-alert>

      <dl class="champion-grid">
        <div class="champion-row">
          <dt>冻结的策略</dt>
          <dd data-testid="champion-strategy-id">{{ orUnregistered(state.strategy_id) }}</dd>
        </div>
        <div class="champion-row">
          <dt>身份 hash</dt>
          <dd data-testid="champion-identity-hash">{{ orUnregistered(state.identity_hash) }}</dd>
        </div>
        <div class="champion-row">
          <dt>冻结时间</dt>
          <dd data-testid="champion-since">{{ orUnregistered(state.since) }}</dd>
        </div>
        <div class="champion-row">
          <dt>冻结人</dt>
          <dd data-testid="champion-actor">{{ orUnregistered(state.actor) }}</dd>
        </div>
        <div class="champion-row">
          <dt>冻结理由</dt>
          <dd data-testid="champion-reason">{{ orUnregistered(state.reason) }}</dd>
        </div>
        <div class="champion-row">
          <dt>证据坐标</dt>
          <dd data-testid="champion-reference">{{ orUnregistered(state.reference) }}</dd>
        </div>
      </dl>

      <div v-if="hasUnfreeze" class="champion-unfreeze" data-testid="champion-unfreeze-block">
        <h3 class="champion-subtitle">解冻记录</h3>
        <dl class="champion-grid">
          <div class="champion-row">
            <dt>解冻时间</dt>
            <dd data-testid="champion-unfrozen-at">{{ orUnregistered(state.unfrozen_at) }}</dd>
          </div>
          <div class="champion-row">
            <dt>解冻人</dt>
            <dd data-testid="champion-unfrozen-actor">{{ orUnregistered(state.unfrozen_actor) }}</dd>
          </div>
          <div class="champion-row">
            <dt>解冻依据</dt>
            <dd data-testid="champion-unfreeze-reference">
              {{ orUnregistered(state.unfreeze_reference) }}
            </dd>
          </div>
        </dl>
      </div>

      <div class="champion-events">
        <h3 class="champion-subtitle">冻结 / 解冻审计</h3>
        <table v-if="events.length > 0" class="champion-table" data-testid="champion-freeze-events">
          <thead>
            <tr>
              <th>时间</th>
              <th>事件</th>
              <th>执行人</th>
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(e, i) in events" :key="`${e.at || 'na'}-${i}`">
              <td>{{ orUnregistered(e.at) }}</td>
              <td>{{ kindText(e.kind) }}</td>
              <td>{{ orUnregistered(e.actor) }}</td>
              <td>{{ eventNote(e) }}</td>
            </tr>
          </tbody>
        </table>
        <n-text v-else depth="3" data-testid="champion-freeze-events-empty">
          未登记：读面没有给出任何冻结 / 解冻审计事件。
        </n-text>
      </div>
    </template>
  </n-card>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { NAlert, NButton, NCard, NTag, NText } from 'naive-ui'
import { ApiError } from '@/api/client'
import {
  getChampionFreezeState,
  type ChampionFreezeEvent,
  type ChampionFreezeState,
} from '@/api/champion'

/**
 * v2 §4 UI 增量的 V1 腿：V1 / challenger 对照里的 **V1 基线状态**。
 *
 * 读面 `GET /api/champion/freeze`（I-V44.P6）的形状本身就是三态，前端不许折叠：
 *   1. 200 + `frozen:true`  = 已冻结；
 *   2. 200 + `frozen:false` = 日志判定未冻结（不是「门禁通过」）；
 *   3. 503 + `code`         = 读不到（链断 / 日志不可读 / 不自洽）——
 *      **不得**渲染成「未冻结」，那是把「不知道」洗成「安全」。
 *
 * 字段缺席一律写「未登记」，不补默认值；冻结 / 解冻是写操作，UI 不提供入口。
 */
const loading = ref(false)
const state = ref<ChampionFreezeState | null>(null)
const error = ref<unknown>(null)
const contractError = ref('')

const frozen = computed(() => state.value?.frozen === true)
const events = computed<ChampionFreezeEvent[]>(() => state.value?.events ?? [])

const hasUnfreeze = computed(() => {
  const s = state.value
  if (!s) return false
  return Boolean(s.unfrozen_at || s.unfrozen_actor || s.unfreeze_reference)
})

const explainText = computed(() => {
  const text = state.value?.explain?.trim()
  return text || '读面没有给出 explain —— 未登记。'
})

const headNote = computed(() =>
  frozen.value
    ? '冻结状态由持久事件日志重放判定。'
    : '这是日志判定的未冻结，不等于基线已验收通过。',
)

interface ErrorView {
  title: string
  detail: string
  type: 'error' | 'warning' | 'info'
  retryable: boolean
}

/** 503 的 code 必须分开读：三种「读不到」不是同一件事。 */
function freezeCodeText(code: string): string {
  switch (code) {
    case 'freeze_chain_broken':
      return '冻结日志哈希链断裂，状态不可判定。这不代表「未冻结」。'
    case 'freeze_store_unavailable':
      return '冻结日志不可读或未接线，状态不可判定。这不代表「未冻结」。'
    case 'freeze_state_undecidable':
      return '冻结日志不自洽（无审计解冻 / 解冻先于冻结），状态不可判定。这不代表「未冻结」。'
    default:
      return `读面返回了未知原因码 ${code}，状态不可判定。这不代表「未冻结」。`
  }
}

function classifyError(e: unknown): ErrorView {
  if (e instanceof ApiError) {
    if (e.status === 404) {
      return {
        title: '读面未提供',
        detail: '这个部署没有 /api/champion/freeze 读面。它不代表「未冻结」，只代表这次查不到。',
        type: 'warning',
        retryable: false,
      }
    }
    if (e.status === 503) {
      const code = typeof e.body?.code === 'string' ? e.body.code : ''
      return {
        title: '读不到 V1 冻结状态',
        detail: code
          ? freezeCodeText(code)
          : '读面没给原因码，状态不可判定。这不代表「未冻结」。',
        type: 'warning',
        retryable: true,
      }
    }
    if (e.status >= 500) {
      return {
        title: '读不到 V1 冻结状态',
        detail: `读面这次没答上来（${e.status}）。这不代表「未冻结」，只是这次没读到。`,
        type: 'warning',
        retryable: true,
      }
    }
    return { title: 'V1 冻结状态读取失败', detail: e.message, type: 'error', retryable: true }
  }
  return {
    title: '读不到 V1 冻结状态',
    detail: '没连上读面。这不代表「未冻结」，只是这次没读到。',
    type: 'warning',
    retryable: true,
  }
}

const errorView = computed(() => (error.value ? classifyError(error.value) : null))

function orUnregistered(value?: string): string {
  const text = value?.trim()
  return text ? text : '未登记'
}

function kindText(kind?: string): string {
  switch (kind) {
    case 'freeze':
      return '冻结'
    case 'unfreeze':
      return '解冻'
    default:
      return kind?.trim() || '未登记'
  }
}

function eventNote(event: ChampionFreezeEvent): string {
  const parts = [event.reason?.trim(), event.reference?.trim()].filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : '未登记'
}

async function load() {
  loading.value = true
  error.value = null
  contractError.value = ''
  try {
    const res = await getChampionFreezeState()
    // 200 但 frozen 不是布尔 = 契约违约：不能按 false 处理，否则「不知道」变「未冻结」。
    if (typeof res?.frozen !== 'boolean') {
      state.value = null
      contractError.value =
        '读面返回 200，但响应里没有布尔型 frozen 字段。冻结状态不可判定——不按「未冻结」处理。'
      return
    }
    state.value = res
  } catch (e: unknown) {
    state.value = null
    error.value = e
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<style scoped>
.champion-baseline {
  margin-bottom: 12px;
}

.champion-lead {
  margin: 0 0 12px;
  font-size: 13px;
  opacity: 0.8;
}

.champion-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.champion-head-note {
  font-size: 12px;
}

.champion-error {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
}

.champion-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 8px 16px;
  margin: 0;
}

.champion-row {
  display: flex;
  gap: 8px;
  min-width: 0;
}

.champion-row dt {
  flex: 0 0 84px;
  font-size: 12px;
  opacity: 0.7;
}

.champion-row dd {
  margin: 0;
  font-size: 13px;
  word-break: break-all;
}

.champion-subtitle {
  margin: 16px 0 8px;
  font-size: 13px;
  font-weight: 600;
}

.champion-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.champion-table th,
.champion-table td {
  border-bottom: 1px solid var(--n-border-color, #efefef);
  padding: 6px 8px;
  text-align: left;
}
</style>
