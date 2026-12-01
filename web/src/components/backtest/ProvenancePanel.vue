<template>
  <n-card size="small" title="血缘" class="prov" data-testid="provenance-panel">
    <p class="prov-lead">
      这次结果是怎么来的。字段照读 <code>GET /api/backtest/{id}/provenance</code>，不由前端推算。
    </p>

    <n-text v-if="loading" depth="3" data-testid="prov-loading">读取血缘…</n-text>

    <div v-else-if="errorView" class="prov-error" data-testid="prov-error">
      <n-alert :type="errorView.type" :title="errorView.title">{{ errorView.detail }}</n-alert>
      <n-button
        v-if="errorView.retryable"
        size="small"
        class="prov-retry"
        data-testid="prov-retry"
        @click="load"
      >
        重试
      </n-button>
    </div>

    <template v-else-if="prov">
      <div class="prov-grid">
        <!-- 三 hash：X0 的 run_spec / dataset_snapshot / risk_rules -->
        <div class="prov-row">
          <span class="prov-label">数据集快照 hash</span>
          <button
            type="button"
            class="prov-value prov-copy"
            data-testid="prov-dataset-hash"
            :title="prov.dataset_snapshot_hash"
            @click="copy('dataset', prov.dataset_snapshot_hash)"
          >
            <span class="prov-hash">{{ shortHash(prov.dataset_snapshot_hash) }}</span>
            <span class="prov-copy-hint">{{ copied === 'dataset' ? '已复制' : '复制' }}</span>
          </button>
          <span class="prov-note">票池 / 区间 / 频率 / 复权口径都编码在这个 hash 里（读面不单列）</span>
        </div>

        <div class="prov-row">
          <span class="prov-label">运行规格 hash</span>
          <button
            type="button"
            class="prov-value prov-copy"
            data-testid="prov-run-spec-hash"
            :title="prov.run_spec_hash"
            @click="copy('runSpec', prov.run_spec_hash)"
          >
            <span class="prov-hash">{{ shortHash(prov.run_spec_hash) }}</span>
            <span class="prov-copy-hint">{{ copied === 'runSpec' ? '已复制' : '复制' }}</span>
          </button>
        </div>

        <div class="prov-row">
          <span class="prov-label">风控规则 hash</span>
          <button
            type="button"
            class="prov-value prov-copy"
            data-testid="prov-risk-rules-hash"
            :title="prov.risk_rules_hash"
            @click="copy('riskRules', prov.risk_rules_hash)"
          >
            <span class="prov-hash">{{ shortHash(prov.risk_rules_hash) || '未配置' }}</span>
            <span class="prov-copy-hint">{{ copied === 'riskRules' ? '已复制' : '复制' }}</span>
          </button>
        </div>

        <div class="prov-row">
          <span class="prov-label">参数 hash</span>
          <button
            type="button"
            class="prov-value prov-copy"
            data-testid="prov-params-hash"
            :title="prov.params_hash"
            @click="copy('params', prov.params_hash)"
          >
            <span class="prov-hash">{{ shortHash(prov.params_hash) || '未登记' }}</span>
            <span class="prov-copy-hint">{{ copied === 'params' ? '已复制' : '复制' }}</span>
          </button>
        </div>

        <!-- seed：0 是真实种子，不能当「没有」 -->
        <div class="prov-row">
          <span class="prov-label">seed</span>
          <button
            type="button"
            class="prov-value prov-copy"
            data-testid="prov-seed"
            @click="copy('seed', String(prov.seed))"
          >
            <span class="prov-hash">{{ prov.seed ?? '未登记' }}</span>
            <span class="prov-copy-hint">{{ copied === 'seed' ? '已复制' : '复制' }}</span>
          </button>
        </div>

        <!-- 数据版本：缺失 = 未登记，不写 0、不写空 -->
        <div class="prov-row">
          <span class="prov-label">数据版本</span>
          <span class="prov-value" data-testid="prov-data-version">{{ dataVersionText }}</span>
        </div>

        <div class="prov-row">
          <span class="prov-label">策略引用</span>
          <span class="prov-value" data-testid="prov-strategy-ref">{{ prov.strategy_ref || '未登记' }}</span>
        </div>

        <div class="prov-row">
          <span class="prov-label">字节码 hash</span>
          <span class="prov-value" data-testid="prov-artifact-hash">{{ artifactHashText }}</span>
        </div>

        <div class="prov-row">
          <span class="prov-label">版本身份</span>
          <span class="prov-value" data-testid="prov-version-hash">{{ prov.version_hash || '未提供' }}</span>
        </div>

        <div class="prov-row">
          <span class="prov-label">执行内核</span>
          <span class="prov-value" data-testid="prov-kernel">{{ prov.kernel || '未登记' }}</span>
        </div>

        <div class="prov-row">
          <span class="prov-label">引擎版本</span>
          <span class="prov-value" data-testid="prov-engine-version">{{ prov.engine_version || '未登记' }}</span>
        </div>

        <div class="prov-row">
          <span class="prov-label">成交时点</span>
          <span class="prov-value" data-testid="prov-fill-timing">{{ prov.fill_timing || '未登记' }}</span>
        </div>

        <div class="prov-row">
          <span class="prov-label">结论</span>
          <n-tag :type="statusTag.type" size="small" :bordered="false" data-testid="prov-run-status">
            {{ statusTag.label }}
          </n-tag>
        </div>

        <div class="prov-row">
          <span class="prov-label">留痕时间</span>
          <span class="prov-value" data-testid="prov-created-at">{{ createdAtText }}</span>
        </div>
      </div>
    </template>
  </n-card>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NAlert, NButton, NCard, NTag, NText } from 'naive-ui'
import { ApiError } from '@/api/client'
import { getRunProvenance, type RunProvenance } from '@/api/provenance'
import { statusTagFor } from '@/utils/runStatus'

/**
 * UI-V2-P1A-PROVENANCE-DISPLAY：run 详情页的「血缘」区。
 *
 * 三条口径不能在前端改掉：
 * 1. 只展示读面给的值，不做推算 —— 数据集身份是一个 hash，不在前端拆票池/频率。
 * 2. 缺失要说「未登记 / 未提供 / 未配置」，不写 0、不写空白冒充已知值。
 * 3. 读面失败要说清是哪一种失败（未收尾 / 从未产出 / 暂不可用），
 *    不能把 503 画成一张字段全空的表 —— 空表会被读成「血缘就是这样」。
 */
const props = defineProps<{ runId: string | null }>()
/** 把数据集 hash 交给同级的面板（W6 数据集快照读面），免得第二份重复请求 */
const emit = defineEmits<{ 'dataset-hash': [hash: string] }>()

const loading = ref(false)
const prov = ref<RunProvenance | null>(null)
const error = ref<unknown>(null)
const copied = ref('')

interface ErrorView {
  title: string
  detail: string
  type: 'error' | 'warning' | 'info'
  retryable: boolean
}

/**
 * 三态错误的展示口径（core 契约的 wire code 与状态码同源）：
 * 409 `provenance_not_ready` / 404 `provenance_not_found` / 500 `provenance_missing`，
 * 以及读面暂时不可用（5xx / 网络）。530 之类不猜，按「暂不可用」处理并允许重试。
 */
function classifyError(e: unknown): ErrorView {
  if (e instanceof ApiError) {
    const code = typeof e.body?.code === 'string' ? e.body.code : ''
    if (e.status === 409 || code === 'provenance_not_ready') {
      return {
        title: '血缘尚未写入',
        detail: '这次运行尚未收尾 —— 留痕在运行结束后写入，结束时再看。',
        type: 'info',
        retryable: false,
      }
    }
    if (e.status === 404) {
      if (code === 'job_not_found') {
        return {
          title: '找不到这次运行',
          detail: '这个回测 id 不存在，血缘无从谈起。',
          type: 'warning',
          retryable: false,
        }
      }
      return {
        title: '这次运行从未产出血缘',
        detail: '失败或取消的运行不写留痕（404 provenance_not_found）。',
        type: 'warning',
        retryable: false,
      }
    }
    if (e.status === 500 && code === 'provenance_missing') {
      return {
        title: '血缘数据完整性异常',
        detail: '终态运行缺少留痕行（provenance_missing），需要后端排查，不是前端能补齐的。',
        type: 'error',
        retryable: false,
      }
    }
    if (e.status >= 500) {
      return {
        title: '血缘暂不可用',
        detail: `读面这次没答上来（${e.status}）。这不代表没有血缘，只是这次没读到。`,
        type: 'warning',
        retryable: true,
      }
    }
    return { title: '血缘读取失败', detail: e.message, type: 'error', retryable: true }
  }
  return {
    title: '血缘暂不可用',
    detail: '没连上读面。这不代表没有血缘，只是这次没读到。',
    type: 'warning',
    retryable: true,
  }
}

const errorView = computed(() => (error.value ? classifyError(error.value) : null))

const dataVersionText = computed(() => {
  const v = prov.value?.data_version
  return typeof v === 'string' && v.trim() ? v.trim() : '数据版本未登记'
})

const artifactHashText = computed(() => {
  const h = prov.value?.artifact_hash
  return h && h.trim() ? h : '无独立字节码'
})

const statusTag = computed(() => {
  const s = prov.value?.result_status
  return s ? statusTagFor(s) : { type: 'info' as const, label: '未收尾' }
})

const createdAtText = computed(() => {
  const t = prov.value?.created_at
  if (!t) return '未登记'
  return t.slice(0, 19).replace('T', ' ')
})

/** 长 hash 截断显示（复制拿到的仍是完整值，title 也挂着完整值） */
function shortHash(h: string | null | undefined): string {
  if (!h) return ''
  return h.length > 16 ? `${h.slice(0, 12)}…` : h
}

async function copy(key: string, value: string) {
  if (!value || value === 'null' || value === 'undefined') return
  try {
    await navigator.clipboard.writeText(value)
    copied.value = key
  } catch {
    copied.value = ''
  }
}

async function load() {
  const id = props.runId
  if (!id) {
    prov.value = null
    error.value = null
    emit('dataset-hash', '')
    return
  }
  loading.value = true
  error.value = null
  try {
    prov.value = await getRunProvenance(id)
    emit('dataset-hash', prov.value.dataset_snapshot_hash || '')
  } catch (e: unknown) {
    prov.value = null
    error.value = e
    emit('dataset-hash', '')
  } finally {
    loading.value = false
  }
}

// runId 变了就重读：同一个面板实例会被重新挂到另一次运行上。
watch(() => props.runId, load, { immediate: true })
</script>

<style scoped>
.prov-lead {
  margin: 0 0 10px;
  font-size: 12px;
  color: var(--q-text3);
}

.prov-lead code {
  font-family: var(--q-mono);
  font-size: 11px;
}

.prov-error {
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: flex-start;
}

.prov-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 8px 16px;
}

.prov-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.prov-label {
  font-size: 11px;
  color: var(--q-text3);
}

.prov-value {
  font-size: 12px;
  color: var(--q-text);
  font-variant-numeric: tabular-nums;
}

.prov-copy {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  align-self: flex-start;
  max-width: 100%;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  text-align: left;
}

.prov-hash {
  font-family: var(--q-mono);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.prov-copy-hint {
  flex-shrink: 0;
  font-size: 10px;
  color: var(--q-text3);
}

.prov-copy:hover .prov-copy-hint,
.prov-copy:focus-visible .prov-copy-hint {
  color: var(--q-primary);
}

.prov-copy:focus-visible {
  outline: 2px solid var(--q-focus);
  outline-offset: 2px;
}

.prov-note {
  font-size: 10px;
  color: var(--q-text3);
}
</style>
