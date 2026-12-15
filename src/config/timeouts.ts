/**
 * Single source for every wait / timeout in the automation.
 *
 * Escalating levels follow the global Playwright settings, which the dashboard
 * raises on each schedule retry (attempt 0 → 1 → 2 → 3):
 *   ACTION_TIMEOUT      10s → 1m → 3m → 5m
 *   NAVIGATION_TIMEOUT  30s → 1m → 3m → 8m
 *
 * Probes (optional "is it there?" checks) and pauses stay fixed: escalating them
 * would make every absent popup cost minutes on a retry.
 *
 * First-run values are never shorter than the hardcoded values they replaced.
 */

function envMs(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

const actionMs = (): number => envMs('ACTION_TIMEOUT', 10_000);
const navigationMs = (): number => envMs('NAVIGATION_TIMEOUT', 30_000);

export const T = {
  /** Global Playwright actionTimeout (click / fill / etc.) */
  get action(): number {
    return actionMs();
  },
  /** Global Playwright navigationTimeout */
  get navigation(): number {
    return navigationMs();
  },

  /** Optional check, tight polling loops — fixed */
  probeFast: envMs('TIMEOUT_PROBE_FAST_MS', 500),
  /** Optional check (popup / modal / branch) — fixed */
  probe: envMs('TIMEOUT_PROBE_MS', 2_000),
  /** Optional check that can paint late — fixed */
  probeLong: envMs('TIMEOUT_PROBE_LONG_MS', 5_000),
  /** Optional check for slow-painting sections — fixed */
  probeSlow: envMs('TIMEOUT_PROBE_SLOW_MS', 20_000),

  /** Required element: 20s → 1m → 3m → 5m */
  get element(): number {
    return Math.max(20_000, actionMs());
  },
  /** Required page / URL / API response: 60s → 1m → 3m → 8m */
  get page(): number {
    return Math.max(60_000, navigationMs());
  },
  /** Known slow page / API (review, save-requisition, listing): 2m → 2m → 3m → 8m */
  get slow(): number {
    return Math.max(120_000, navigationMs());
  },
  /** Very slow flows (seat-map loops, long polls): 5m → 5m → 5m → 8m */
  get verySlow(): number {
    return Math.max(300_000, navigationMs());
  },
};

/** Fixed sleeps between steps (waitForTimeout). Not timeouts — never escalate. */
export const PAUSE = {
  tiny: envMs('PAUSE_TINY_MS', 300),
  short: envMs('PAUSE_SHORT_MS', 500),
  medium: envMs('PAUSE_MEDIUM_MS', 1_000),
  long: envMs('PAUSE_LONG_MS', 2_000),
  xlong: envMs('PAUSE_XLONG_MS', 3_000),
};
