<template>
  <n-card size="small" title="监控" class="monitor" data-testid="monitor-panel">
    <p class="monitor-lead">
      这次运行的监控结论。字段照读 <code>GET /api/backtest/{id}/monitor</code>，不由前端推算；
      监控算不出来就是「未评估」，不写 0。
    </p>

    <n-text v-if="loading" depth="3" data-testid="monitor-loading">读取监控结论…</n-text>

    <div v-else-if="errorView" class="monitor-error" data-testid="monitor-error">
      <n-alert :type="errorView.type" :title="errorView.title">{{ errorView.detail }}</n-alert>
      <n-button
        v-if="errorView.retryable"
        size="small"
        class="monitor-retry"
        data-testid="monitor-retry"
        @click="load"
      >
        重试
      </n-button>
    </div>

    <template v-else-if="report">
      <div class="monitor-head">
        <n-tag :type="statusTag.type" size="small" :bordered="false" data-testid="monitor-status">
          {{ statusTag.label }}
        </n-tag>
        <!-- 证据链入口：监控结论是运行时观测，没有 content_hash 坐标也要能点开看原因 -->
        <EvidenceProbe label="监控结论" :hash="null" :reason="EVIDENCE_REASON" />
      </div>

      <!-- 未评估态：monitor_unavailable 不是「健康」，也不是「0 次回退」 -->
      <n-alert
        v-if="unavailable"
        type="warning"
        title="未评估 —— 这次运行没有监控结论"
        data-testid="monitor-unavailable"
      >
        <ul class="monitor-reasons">
          <li
            v-for="code in unavailableReasons"
            :key="code"
            data-testid="monitor-unavailable-reason"
          >
            {{ reasonText(code) }}
          </li>
        </ul>
        <span class="monitor-note">
          未评估不等于「没问题」，也不等于「0 次回退」—— 没算出来就是没算出来。
        </span>
      </n-alert>

      <div v-else class="monitor-grid">
        <!-- 回退态：检测失败的天数必须可见，否则「一整年 sideways」分不清是市场如此还是检测失败 -->
        <div class="monitor-row">
          <span class="monitor-label">市场状态回退</span>
          <span class="monitor-value" data-testid="monitor-regime-fallbacks">{{ fallbackText }}</span>
          <span v-if="hasFallback" class="monitor-flag" data-testid="monitor-regime-fallback-flag">
            回退 {{ regime?.fallbacks }} 天
          </span>
          <span class="monitor-note" data-testid="monitor-regime-fallback-note">{{ fallbackNote }}</span>
        </div>

        <div class="monitor-row">
          <span class="monitor-label">状态观测</span>
          <span class="monitor-value" data-testid="monitor-regime-observations">{{ observationsText }}</span>
          <span class="monitor-note" data-testid="monitor-regime-range">{{ regimeRangeText }}</span>
        </div>

        <div class="monitor-row">
          <span class="monitor-label">主导状态</span>
          <span class="monitor-value" data-testid="monitor-regime-dominant">{{ dominantText }}</span>
        </div>

        <!-- 对照态：两窗对拍没跑成 = 未评估，不是「测了没漂移」 -->
        <div class="monitor-row">
          <span class="monitor-label">两窗对照（漂移）</span>
          <span class="monitor-value" data-testid="monitor-drift-state">{{ driftStateText }}</span>
          <span class="monitor-note" data-testid="monitor-drift-note">{{ driftNote }}</span>
        </div>

        <div class="monitor-row">
          <span class="monitor-label">滚动 Sharpe</span>
          <span class="monitor-value" data-testid="monitor-perf-sharpe">{{ perfText('rolling_sharpe') }}</span>
        </div>

        <div class="monitor-row">
          <span class="monitor-label">最大回撤</span>
          <span class="monitor-value" data-testid="monitor-perf-drawdown">{{ perfText('max_drawdown') }}</span>
        </div>

        <div class="monitor-row">
          <span class="monitor-label">胜率</span>
          <span class="monitor-value" data-testid="monitor-perf-winrate">{{ perfText('win_rate') }}</span>
        </div>

        <div class="monitor-row">
          <span class="monitor-label">连续亏损</span>
          <span class="monitor-value" data-testid="monitor-perf-losses">{{ perfText('consecutive_losses') }}</span>
          <span class="monitor-note" data-testid="monitor-perf-observations">{{ perfObservationsText }}</span>
        </div>
      </div>
    </template>
  </n-card>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NAlert, NButton, NCard, NTag, NText } from 'naive-ui'
import { ApiError } from '@/api/client'
import { getBacktestMonitor, type BacktestMonitor, type MonitorStatus } from '@/api/monitor'
import { fmtNumber, fmtPercent } from '@/utils/format'
import EvidenceProbe from '@/components/evidence/EvidenceProbe.vue'

/**
 * W6 前端支撑：run 级监控读面的展示（`CORE-V2-P2A-A`）。
 *
 * 四条口径不能在前端改掉：
 * 1. `monitor_unavailable` 是「未评估」，不是健康态 —— 不渲染任何 0 值，只列原因；
 * 2. `regime.fallbacks` 是检测失败、退回默认值的天数 —— 回退态必须可见，
 *    否则「一整年 sideways」分不清是市场如此还是检测一直失败；
 * 3. `drift.available === false` 是「没测」，不是「测了没漂移」；
 * 4. 缺观测（observations = 0 / 字段缺席）写「未登记」，不写 0。
 */
const props = defineProps<{ runId: string | null }>()

const loading = ref(false)
const report = ref<BacktestMonitor | null>(null)
const error = ref<unknown>(null)

const EVIDENCE_REASON =
  '监控结论是这次运行的运行时观测，不落在 ingest.raw 里，所以没有 content_hash 坐标可回溯。' +
  '要质问它，该问的是：这次运行有没有真的算过 regime / drift —— status 与 unavailable 已写明。'

interface ErrorView {
  title: string
  detail: string
  type: 'error' | 'warning' | 'info'
  retryable: boolean
}

function classifyError(e: unknown): ErrorView {
  if (e instanceof ApiError) {
    if (e.status === 404) {
      return {
        title: '找不到这次运行',
        detail: '这个回测 id 不存在，监控结论无从谈起。',
        type: 'warning',
        retryable: false,
      }
    }
    if (e.status >= 500) {
      return {
        title: '监控暂不可用',
        detail: `读面这次没答上来（${e.status}）。这不代表没有监控结论，只是这次没读到。`,
        type: 'warning',
        retryable: true,
      }
    }
    return { title: '监控读取失败', detail: e.message, type: 'error', retryable: true }
  }
  return {
    title: '监控暂不可用',
    detail: '没连上读面。这不代表没有监控结论，只是这次没读到。',
    type: 'warning',
    retryable: true,
  }
}

const errorView = computed(() => (error.value ? classifyError(error.value) : null))

const unavailable = computed(() => report.value?.status === 'monitor_unavailable')

const unavailableReasons = computed<string[]>(() => {
  const r = report.value
  if (!r) return []
  const list = r.unavailable ?? []
  if (list.length) return list
  // 旧版读面只给单个 reason；没有原因也不能编一个「健康」
  return r.reason ? [r.reason] : []
})

/** 原因码 → 人话；未知码原样显示（不猜语义，也不吞掉） */
function reasonText(code: string): string {
  switch (code) {
    case 'monitor_report_missing':
      return '这次运行还没收尾（或早于监控读面）—— 监控结论在运行结束后才写。'
    case 'persisted_run_has_no_monitor_evidence':
      return '这次运行只在作业库里有记录，没有监控证据（由别的进程跑 / 内存态已被驱逐）。'
    default:
      return code
  }
}

const statusTag = computed<{ type: 'success' | 'warning' | 'default'; label: string }>(() => {
  const s: MonitorStatus | undefined = report.value?.status
  if (s === 'ok') return { type: 'success', label: '监控正常' }
  if (s === 'degraded') return { type: 'warning', label: '结论不利' }
  return { type: 'default', label: '未评估' }
})

const regime = computed(() => report.value?.regime ?? null)
const drift = computed(() => report.value?.drift ?? null)
const performance = computed(() => report.value?.performance ?? null)

const regimeObserved = computed(() => (regime.value?.observations ?? 0) > 0)

const observationsText = computed(() =>
  regimeObserved.value ? String(regime.value?.observations) : '未登记',
)

const fallbackText = computed(() => {
  if (!regimeObserved.value) return '未登记'
  return `${regime.value?.fallbacks ?? 0} / ${regime.value?.observations} 天`
})

const hasFallback = computed(() => regimeObserved.value && (regime.value?.fallbacks ?? 0) > 0)

const fallbackNote = computed(() => {
  if (!regimeObserved.value) return '没有状态观测，回退天数没有分母 —— 未登记'
  if (hasFallback.value) {
    return '检测失败的那些天引擎退回默认值（sideways / medium），不能读成市场判断。'
  }
  return '没有检测失败的天。'
})

function trendLabel(v?: string): string {
  switch (v) {
    case 'bull':
      return '上行'
    case 'bear':
      return '下行'
    case 'sideways':
      return '横盘'
    default:
      return ''
  }
}

function volatilityLabel(v?: string): string {
  switch (v) {
    case 'low':
      return '低波动'
    case 'medium':
      return '中波动'
    case 'high':
      return '高波动'
    default:
      return ''
  }
}

const dominantText = computed(() => {
  if (!regimeObserved.value) return '未登记'
  const t = regime.value?.dominant_trend
  const v = regime.value?.dominant_volatility
  const parts = [
    t ? trendLabel(t) || t : '状态未登记',
    v ? volatilityLabel(v) || v : '波动未登记',
  ]
  return parts.join(' · ')
})

const regimeRangeText = computed(() => {
  const first = regime.value?.first_date
  const last = regime.value?.last_date
  return first && last ? `${first} → ${last}` : '区间未登记'
})

const driftStateText = computed(() => {
  if (!drift.value) return '未登记'
  if (!drift.value.available) return '未评估（两窗对照没跑成）'
  if (drift.value.detected) {
    return `检测到漂移：${drift.value.drift_type || '类型未登记'} / ${drift.value.severity || '严重度未登记'}`
  }
  return '已对照，未检测到漂移'
})

const driftNote = computed(() => {
  const d = drift.value
  if (!d) return '读面没有漂移字段 —— 未登记'
  if (!d.available) {
    return '检测器没装配或报错：这是「没测」，不是「测了没漂移」。'
  }
  const stat = `统计量 ${fmtNumber(d.statistic, 2)}`
  return d.message ? `${stat} · ${d.message}` : stat
})

const perfObserved = computed(() => (performance.value?.observations ?? 0) > 0)

const perfObservationsText = computed(() =>
  perfObserved.value ? `观测 ${performance.value?.observations} 天` : '没有滚动观测 —— 未登记',
)

/** 滚动指标只在有观测时展示；没观测写「未登记」，不落 0 */
function perfText(key: 'rolling_sharpe' | 'max_drawdown' | 'win_rate' | 'consecutive_losses'): string {
  if (!perfObserved.value) return '未登记'
  const value = performance.value?.[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) return '未登记'
  if (key === 'max_drawdown' || key === 'win_rate') return fmtPercent(value)
  if (key === 'consecutive_losses') return String(value)
  return fmtNumber(value, 2)
}

async function load() {
  const id = props.runId
  if (!id) {
    report.value = null
    error.value = null
    return
  }
  loading.value = true
  error.value = null
  try {
    report.value = await getBacktestMonitor(id)
  } catch (e: unknown) {
    report.value = null
    error.value = e
  } finally {
    loading.value = false
  }
}

watch(() => props.runId, load, { immediate: true })
</script>

<style scoped>
.monitor-lead {
  margin: 0 0 10px;
  font-size: 12px;
  color: var(--q-text3);
}

.monitor-lead code {
  font-family: var(--q-mono);
  font-size: 11px;
}

.monitor-error {
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: flex-start;
}

.monitor-head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}

.monitor-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 8px 16px;
}

.monitor-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.monitor-label {
  font-size: 11px;
  color: var(--q-text3);
}

.monitor-value {
  font-size: 12px;
  color: var(--q-text);
  font-variant-numeric: tabular-nums;
}

/* 回退态要看得见：文字 + 描边，不靠颜色单义传达 */
.monitor-flag {
  align-self: flex-start;
  padding: 0 6px;
  font-size: 10px;
  font-weight: 600;
  color: var(--q-warning);
  border: 1px solid var(--q-warning);
  border-radius: var(--q-radius-xs);
}

.monitor-note {
  font-size: 10px;
  color: var(--q-text3);
}

.monitor-reasons {
  margin: 4px 0;
  padding-left: 18px;
  font-size: 12px;
}
</style>
