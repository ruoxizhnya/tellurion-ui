<template>
  <div v-if="verdict" class="verdict-bars" data-testid="verdict-bars">
    <div v-for="dim in DIMENSION_ORDER" :key="dim" class="bar-row" :data-testid="`verdict-row-${dim}`">
      <span class="dim-label">{{ dimensionLabel(dim) }}</span>
      <span class="track">
        <span
          v-if="isAssessed(dim)"
          class="fill"
          :style="{ width: `${fillPercent(dim)}%` }"
          :data-testid="`verdict-fill-${dim}`"
        ></span>
        <span v-else class="unassessed" :data-testid="`verdict-unassessed-${dim}`">未评估</span>
      </span>
      <span class="value" :data-testid="`verdict-value-${dim}`">
        {{ isAssessed(dim) ? valueOf(dim).toFixed(2) : '—' }}
      </span>
    </div>

    <!-- 未评估不等于 0 分：一维没查，整张卡的把握就不能按「已查过的几维」算 -->
    <n-text v-if="hasUnassessed" depth="3" class="veto" data-testid="verdict-veto">
      未评估维度行使否决权：综合概率只取已评估维度的最小值（未评估 ≠ 0 分）。
    </n-text>

    <!-- 试验分账：环境失败单列，与「策略失败」「未评估」互不混算 -->
    <div v-if="trialKnown" class="trial-accounting" data-testid="verdict-trials">
      <span class="trial-item">
        试验 <b data-testid="verdict-total">{{ totalText }}</b>
      </span>
      <span class="trial-item">
        环境失败 <b data-testid="verdict-env-failed">{{ failedText }}</b>
      </span>
      <span class="trial-item">
        有效试验 <b data-testid="verdict-effective">{{ effectiveText }}</b>
      </span>
      <span v-if="integrity === 'incomplete'" class="trial-flag" data-testid="verdict-incomplete">
        验证不完整
      </span>
      <span v-else-if="integrity === 'complete'" class="trial-flag complete" data-testid="verdict-complete">
        验证完整
      </span>
      <span v-else class="trial-flag unknown" data-testid="verdict-integrity-unknown">
        环境失败未登记，验证是否完整不可判定
      </span>
    </div>
    <n-text v-if="integrity === 'incomplete'" depth="3" class="veto" data-testid="verdict-incomplete-note">
      环境失败与策略失败是两回事：它表示这一轮有尝试没跑出可评价的结果（数据 / 执行侧），
      结论不能按完整验证读。
    </n-text>
  </div>

  <!-- 无裁决不等于 0 分：失败尝试没有可被证伪的东西，写成 0 会读成"查过且很差" -->
  <div v-else class="verdict-empty" data-testid="verdict-no-record">
    无验证记录 —— 失败的尝试没有可被证伪的东西，不画 0 分。
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { NText } from 'naive-ui'
import { DIMENSION_ORDER, dimensionLabel, type Verdict } from '@/api/explore'

/**
 * A-14 候选卡六维微条。
 *
 * 只做展示：概率口径仍由 `assessedProbability`（min + 否决）决定，卡片上的 P 与这里
 * 不各算一遍。`unassessed` 维**不画 0 长度的条**，而是直接把「未评估」写在轨道上 ——
 * 一条贴着底线的条会被读成「已经评估过、得 0 分」，那是相反的意思。
 */
const props = defineProps<{
  verdict: Verdict | null
  /** 试验总数（含失败）。读面给的是 run 口径；调用方负责同一口径 */
  numTrials?: number
  /** 环境失败数（没跑出可评价结果的尝试），与 `num_trials` 同一口径 */
  failedTrials?: number
}>()

const skipped = computed(() => new Set(props.verdict?.unassessed ?? []))

function isAssessed(dim: string): boolean {
  if (skipped.value.has(dim)) return false
  const p = props.verdict?.dimensions[dim]
  return typeof p === 'number' && Number.isFinite(p)
}

function valueOf(dim: string): number {
  return props.verdict?.dimensions[dim] ?? 0
}

function fillPercent(dim: string): number {
  const p = valueOf(dim)
  return Math.max(0, Math.min(100, Math.round(p * 100)))
}

const hasUnassessed = computed(() => DIMENSION_ORDER.some((dim) => !isAssessed(dim)))

// ── 试验分账（UI-V2-P1A-ENV-FAILURE-COLUMN） ────────────────────────────────
//
// 「环境失败」= 这次尝试没跑出可评价的结果（数据 / 执行侧），与「策略失败」
// （跑出来了但结论差）不是同一件事。分子未知时写「未登记」：把未知写成 0
// 会读成"零失败"，那是替读面编一个更好看的结论。
const totalTrials = computed<number | null>(() => props.numTrials ?? props.verdict?.num_trials ?? null)
const failedTrials = computed<number | null>(() => props.failedTrials ?? props.verdict?.failed_trials ?? null)

const trialKnown = computed(() => totalTrials.value !== null || failedTrials.value !== null)

const effectiveTrials = computed<number | null>(() => {
  const total = totalTrials.value
  const failed = failedTrials.value
  // 失败数 > 总数是契约违约；此时不硬算一个负数冒充"有效试验"
  if (total === null || failed === null || failed > total) return null
  return total - failed
})

type Integrity = 'incomplete' | 'complete' | 'unknown'

const integrity = computed<Integrity>(() => {
  const failed = failedTrials.value
  if (failed === null) return 'unknown'
  return failed > 0 ? 'incomplete' : 'complete'
})

const totalText = computed(() => (totalTrials.value === null ? '未登记' : String(totalTrials.value)))
const failedText = computed(() => (failedTrials.value === null ? '未登记' : String(failedTrials.value)))
const effectiveText = computed(() =>
  effectiveTrials.value === null ? '未登记' : String(effectiveTrials.value),
)
</script>

<style scoped>
.verdict-bars {
  display: flex;
  flex-direction: column;
  gap: 3px;
  max-width: 420px;
}

.bar-row {
  display: grid;
  grid-template-columns: 40px 1fr 40px;
  align-items: center;
  gap: 8px;
  font-size: 11px;
}

.dim-label {
  color: var(--q-text3);
}

.track {
  position: relative;
  display: block;
  height: 6px;
  border-radius: 3px;
  background: var(--q-surface3);
  overflow: hidden;
}

.fill {
  display: block;
  height: 100%;
  border-radius: 3px;
  /* --q-primary 明令不可作填充（variables.css:25），这里用数据系列色 */
  background: var(--q-series-1);
}

/* 「未评估」占满轨道：它是状态，不是分数 */
.unassessed {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 9px;
  line-height: 1;
  color: var(--q-warning);
  border: 1px dashed var(--q-border);
  border-radius: 3px;
  background: transparent;
}

.value {
  color: var(--q-text2);
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.veto {
  display: block;
  font-size: 10px;
  margin-top: 2px;
}

/* 试验分账：环境失败与「策略失败 / 未评估」三列并列，不合并成一个"失败率" */
.trial-accounting {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
  margin-top: 4px;
  font-size: 10px;
  color: var(--q-text3);
}

.trial-item b {
  font-family: var(--q-mono);
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  color: var(--q-text2);
}

.trial-flag {
  padding: 0 6px;
  font-size: 10px;
  font-weight: 600;
  color: var(--q-warning);
  border: 1px solid var(--q-warning);
  border-radius: var(--q-radius-xs);
}

.trial-flag.complete {
  color: var(--q-text3);
  border-color: var(--q-border);
}

.trial-flag.unknown {
  color: var(--q-text3);
  border-color: var(--q-border);
  border-style: dashed;
}

.verdict-empty {
  font-size: 11px;
  color: var(--q-text3);
}
</style>
