/**
 * Per-run Playwright test timeout.
 * Dashboard schedule retries escalate via PLAYWRIGHT_TEST_TIMEOUT_MS (3→6→12→15 min).
 */
const DEFAULT_MS = 3 * 60 * 1000;
const MAX_MS = 15 * 60 * 1000;

export function getTestTimeoutMs(): number {
  const raw = Number(process.env.PLAYWRIGHT_TEST_TIMEOUT_MS);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_MS;
  return Math.min(Math.max(Math.floor(raw), 60_000), MAX_MS);
}

/** Convenience for test.setTimeout / testInfo.setTimeout */
export const TEST_TIMEOUT_MS = getTestTimeoutMs();
