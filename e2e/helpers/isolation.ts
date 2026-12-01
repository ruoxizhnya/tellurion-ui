import { Page, expect } from '@playwright/test';

export async function clearTestState(page: Page): Promise<void> {
  await page.evaluate(() => {
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch (e) {}
  });
}

export async function resetPiniaStores(page: Page): Promise<void> {
  await page.evaluate(() => {
    const piniaKey = '__pinia__';
    if (typeof window !== 'undefined' && piniaKey in window) {
      try {
        delete (window as any)[piniaKey];
      } catch (e) {}
    }
  });
}

export async function isolateTestEnvironment(page: Page): Promise<void> {
  await clearTestState(page);
  await resetPiniaStores(page);
  await seedParamLock(page);
}

/**
 * V-40.P2（E-V40-1）：`POST /api/backtest` 的同步与异步两条腿都要求
 * `locked_params`，缺了拒跑、锁定值与实际不等也拒跑。
 *
 * e2e 里「运行回测 / 快速回测」点下去必须真的走到网络，所以每个用例前播种
 * 一版**固定的口径档案**（与本地 `utils/paramLock.ts` 同一个 localStorage 键）。
 * 这不是为了让测试变绿而绕过校验 —— 产品行为（缺锁本地拦下）另有单测覆盖；
 * 这里只是替被测页面准备它从用户手里本应拿到的输入。
 *
 * 用 addInitScript：beforeEach 时页面通常还停在 about:blank，直接 evaluate
 * 写 localStorage 会抛 SecurityError；init script 在每次导航时执行。
 */
export const E2E_LOCKED_PARAMS = {
  fill_timing: 'next_open',
  slippage_rate: 0.001,
  commission_rate: 0.0003,
} as const;

export async function seedParamLock(page: Page): Promise<void> {
  await page.addInitScript((params) => {
    try {
      localStorage.setItem(
        'quantlab:backtest:locked_params',
        JSON.stringify({ params, savedAt: '2026-12-01T00:00:00.000Z' }),
      );
    } catch (e) {
      /* localStorage 不可用时页面会显示「未锁定」，由用例自己失败 */
    }
  }, E2E_LOCKED_PARAMS);
}

export function withTestIsolation() {
  return async ({ page }: { page: Page }) => {
    await isolateTestEnvironment(page);
  };
}
