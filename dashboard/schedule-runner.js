/**
 * Scheduled dashboard runs (prod all-suites every N hours).
 * Enable with SCHEDULE_PROD_ALL_ENABLED=true on the deploy host.
 *
 * Fail chain (scheduled only):
 *   fail → wait 5m → retry #1
 *   fail → wait 5m → retry #2
 *   fail → wait 10m → retry #3 (final)
 *   still fail → Teams failure card (marks awaiting-recovery)
 *   later schedule ends green (first try or after retries) → one-shot healthy card
 *
 * Timeout ladders (Option B — every retry, any fail reason), attempt 0 → 1 → 2 → 3:
 *   test:       3m  → 6m → 12m → 15m (cap)
 *   action:     10s → 1m → 3m  → 5m
 *   navigation: 30s → 1m → 3m  → 8m
 *
 * Retries re-run only the suites that failed. Hourly ticks are skipped while a
 * scheduled run or its retry chain is still in progress. Intermediate fails in
 * the chain do not post Teams; only final fail or recovery-pass does.
 */

const { getCuratedFunnelSuites } = require('./test-suite-discovery');

/** Delays after failed attempts 0, 1, 2 (before starting next retry). */
const DEFAULT_RETRY_DELAYS_MS = [5 * 60 * 1000, 5 * 60 * 1000, 10 * 60 * 1000];

/** Playwright test timeout per attempt index (0..3). */
const DEFAULT_TIMEOUT_LADDER_MS = [3 * 60 * 1000, 6 * 60 * 1000, 12 * 60 * 1000, 15 * 60 * 1000];

/** Playwright actionTimeout (click/fill/etc.) per attempt index (0..3). */
const DEFAULT_ACTION_TIMEOUT_LADDER_MS = [10 * 1000, 60 * 1000, 3 * 60 * 1000, 5 * 60 * 1000];

/** Playwright navigationTimeout (goto/waitForURL-style nav) per attempt index (0..3). */
const DEFAULT_NAVIGATION_TIMEOUT_LADDER_MS = [30 * 1000, 60 * 1000, 3 * 60 * 1000, 8 * 60 * 1000];

const MAX_SCHEDULE_RETRY_ATTEMPT = 3; // final retry index

/** Guards against a lost completion callback blocking the schedule forever. */
const DEFAULT_CHAIN_STALE_MS = 4 * 60 * 60 * 1000;

/** In-flight scheduled run / retry chain (one at a time). */
let activeChain = null;

function chainStaleMs() {
  const n = Number(process.env.SCHEDULE_CHAIN_MAX_MS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_CHAIN_STALE_MS;
}

function isChainActive() {
  if (!activeChain) return false;
  if (Date.now() - activeChain.startedAt > chainStaleMs()) {
    console.warn(
      `[SCHEDULE] Chain ${activeChain.reason} older than ${chainStaleMs() / 60000}m — treating as stale`
    );
    activeChain = null;
    return false;
  }
  return true;
}

function startChain(reason) {
  activeChain = { reason, startedAt: Date.now() };
}

function endChain(why) {
  if (activeChain) {
    console.log(`[SCHEDULE] Chain ${activeChain.reason} finished (${why})`);
  }
  activeChain = null;
}

/** Suite keys that failed in this run (from failureBreakdown), limited to known suites. */
function failedSuiteKeys(testData) {
  const known = getCuratedFunnelSuites();
  const items = testData?.failureBreakdown?.items || [];
  return [...new Set(items.map((i) => i.key).filter((k) => k && known[k]))];
}

function hoursToMs(hours) {
  const h = Number(hours);
  if (!Number.isFinite(h) || h <= 0) return 1 * 60 * 60 * 1000;
  return h * 60 * 60 * 1000;
}

function parseMsList(envVal, fallback) {
  if (!envVal || typeof envVal !== 'string') return fallback;
  const parts = envVal
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n >= 0);
  return parts.length ? parts : fallback;
}

function retryDelaysMs() {
  return parseMsList(process.env.SCHEDULE_FAIL_RETRY_DELAYS_MS, DEFAULT_RETRY_DELAYS_MS);
}

function timeoutLadderMs() {
  return parseMsList(process.env.SCHEDULE_TIMEOUT_LADDER_MS, DEFAULT_TIMEOUT_LADDER_MS);
}

function pickFromLadder(ladder, attempt) {
  const idx = Math.min(Math.max(Number(attempt) || 0, 0), ladder.length - 1);
  return ladder[idx];
}

function timeoutForAttempt(attempt) {
  return pickFromLadder(timeoutLadderMs(), attempt);
}

function actionTimeoutForAttempt(attempt) {
  return pickFromLadder(
    parseMsList(process.env.SCHEDULE_ACTION_TIMEOUT_LADDER_MS, DEFAULT_ACTION_TIMEOUT_LADDER_MS),
    attempt
  );
}

function navigationTimeoutForAttempt(attempt) {
  return pickFromLadder(
    parseMsList(process.env.SCHEDULE_NAVIGATION_TIMEOUT_LADDER_MS, DEFAULT_NAVIGATION_TIMEOUT_LADDER_MS),
    attempt
  );
}

/**
 * POST /api/test/run for schedule (and fail-retry).
 * @param {object} opts
 */
async function postScheduledRun(listenPort, reason, extra = {}) {
  const url = `http://127.0.0.1:${listenPort}/api/test/run`;
  const scheduleEnv = process.env.SCHEDULE_PROD_ALL_ENV || 'production';
  const scheduleSuite = process.env.SCHEDULE_PROD_ALL_SUITE || 'all';
  const attempt = Number(extra.scheduleRetryAttempt) || 0;
  const playwrightTestTimeoutMs =
    Number(extra.playwrightTestTimeoutMs) || timeoutForAttempt(attempt);

  const body = {
    environment: scheduleEnv,
    browser: 'chromium',
    testSuite: scheduleSuite,
    workers: '1',
    // Suite-level retry via queueScheduledFailRetry — not Playwright per-test retries
    retries: '0',
    headed: false,
    generateAllure: true,
    scheduled: true,
    scheduleRetryAttempt: attempt,
    playwrightTestTimeoutMs,
    ...extra,
  };
  // re-apply after spread so ladder wins if extra omitted timeout
  body.playwrightTestTimeoutMs =
    Number(extra.playwrightTestTimeoutMs) || timeoutForAttempt(Number(body.scheduleRetryAttempt) || 0);
  body.scheduleRetryAttempt = Number(body.scheduleRetryAttempt) || 0;
  body.playwrightActionTimeoutMs =
    Number(extra.playwrightActionTimeoutMs) || actionTimeoutForAttempt(body.scheduleRetryAttempt);
  body.playwrightNavigationTimeoutMs =
    Number(extra.playwrightNavigationTimeoutMs) || navigationTimeoutForAttempt(body.scheduleRetryAttempt);

  console.log(
    `[SCHEDULE] ${reason} — POST suite=${body.testSuites ? body.testSuites.join(',') : body.testSuite} ENV=${body.environment}` +
      ` attempt=${body.scheduleRetryAttempt} timeoutMs=${body.playwrightTestTimeoutMs}` +
      ` actionMs=${body.playwrightActionTimeoutMs} navMs=${body.playwrightNavigationTimeoutMs} → ${url}` +
      (body.scheduleRetryAttempt > 0 ? ' (fail-retry)' : '')
  );
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const resBody = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error(
        `[SCHEDULE] Failed HTTP ${res.status}: ${resBody.error || resBody.message || JSON.stringify(resBody).slice(0, 200)}`
      );
      endChain(`start failed HTTP ${res.status}`);
      return { ok: false, status: res.status, body: resBody };
    }
    console.log(
      `[SCHEDULE] Started testId=${resBody.testId || '?'} suite=${body.testSuites ? body.testSuites.join(',') : body.testSuite}` +
        ` env=${body.environment} attempt=${body.scheduleRetryAttempt}`
    );
    return { ok: true, testId: resBody.testId, body: resBody };
  } catch (err) {
    console.error(`[SCHEDULE] Error: ${err instanceof Error ? err.message : String(err)}`);
    endChain('start error');
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * After a scheduled run fails: queue next retry in the chain (up to 3).
 * @returns {boolean} true if a retry was queued (caller should suppress Teams fail card)
 */
function queueScheduledFailRetry(testData, port) {
  if (!testData?.scheduled) return false;
  if (testData.scheduleRetryQueued) return Boolean(testData.suppressTeamsFail);

  const failed =
    testData.status === 'failed' ||
    (testData.exitCode !== undefined &&
      testData.exitCode !== null &&
      testData.exitCode !== 0);
  if (!failed) {
    endChain(`${testData.id} passed`);
    return false;
  }

  const attempt = Number(testData.scheduleRetryAttempt) || 0;
  if (attempt >= MAX_SCHEDULE_RETRY_ATTEMPT) {
    console.log(
      `[SCHEDULE] ${testData.id} failed on final attempt=${attempt} — Teams fail card allowed`
    );
    endChain(`${testData.id} failed final attempt`);
    return false;
  }

  const delays = retryDelaysMs();
  const delayMs = delays[Math.min(attempt, delays.length - 1)];
  const nextAttempt = attempt + 1;
  const nextTimeoutMs = timeoutForAttempt(nextAttempt);
  const listenPort = port || process.env.PORT || 8001;

  // Re-run only what broke; fall back to this run's selection if nothing parsed
  const failedKeys = failedSuiteKeys(testData);
  const prevSuites =
    Array.isArray(testData.testSuites) && testData.testSuites.length ? testData.testSuites : null;
  const retrySuites = failedKeys.length ? failedKeys : prevSuites;
  const retrySuiteLabel = retrySuites
    ? retrySuites.join(',')
    : testData.testSuite || process.env.SCHEDULE_PROD_ALL_SUITE || 'all';

  testData.scheduleRetryQueued = true;
  testData.suppressTeamsFail = true;
  if (!activeChain) startChain(`retry-of:${testData.id}`);

  console.log(
    `[SCHEDULE] ${testData.id} failed attempt=${attempt} — retry #${nextAttempt} in ${delayMs / 1000}s` +
      ` suites=${retrySuiteLabel} timeoutMs=${nextTimeoutMs} (Teams fail deferred)`
  );

  const timer = setTimeout(() => {
    void postScheduledRun(listenPort, `fail-retry-${nextAttempt}-of:${testData.id}`, {
      environment: testData.environment || process.env.SCHEDULE_PROD_ALL_ENV || 'production',
      browser: testData.browser || 'chromium',
      testSuite: retrySuites ? undefined : retrySuiteLabel,
      testSuites: retrySuites || undefined,
      workers: '1',
      retries: '0',
      headed: false,
      generateAllure: true,
      scheduled: true,
      scheduleRetry: true,
      scheduleRetryAttempt: nextAttempt,
      playwrightTestTimeoutMs: nextTimeoutMs,
      scheduleRetryOf: testData.id,
    });
  }, delayMs);
  if (typeof timer.unref === 'function') timer.unref();

  return true;
}

/**
 * @param {number|string} port dashboard listen port
 */
function startProdAllSuitesScheduler(port) {
  const enabled =
    process.env.SCHEDULE_PROD_ALL_ENABLED === 'true' ||
    process.env.SCHEDULE_PROD_ALL_ENABLED === '1';
  if (!enabled) {
    console.log('[SCHEDULE] Prod all-suites disabled (set SCHEDULE_PROD_ALL_ENABLED=true)');
    return { enabled: false };
  }

  const listenPort = port || process.env.PORT || 8001;
  const intervalMs = hoursToMs(process.env.SCHEDULE_PROD_ALL_HOURS || 1);
  const runOnStart =
    process.env.SCHEDULE_PROD_ALL_RUN_ON_START === 'true' ||
    process.env.SCHEDULE_PROD_ALL_RUN_ON_START === '1';

  const delays = retryDelaysMs();
  const ladder = timeoutLadderMs();
  console.log(
    `[SCHEDULE] Prod all-suites every ${intervalMs / 3600000}h (SCHEDULE_PROD_ALL_HOURS)`
  );
  console.log(
    `[SCHEDULE] Fail-retry delays (s): ${delays.map((d) => d / 1000).join(', ')} | ` +
      `timeout ladder (s): ${ladder.map((d) => d / 1000).join(', ')}`
  );
  const kickOff = (reason) => {
    if (isChainActive()) {
      const ageMin = Math.round((Date.now() - activeChain.startedAt) / 60000);
      console.log(
        `[SCHEDULE] ${reason} skipped — ${activeChain.reason} still in progress (${ageMin}m)`
      );
      return;
    }
    startChain(reason);
    void postScheduledRun(listenPort, reason, {
      scheduleRetryAttempt: 0,
      playwrightTestTimeoutMs: timeoutForAttempt(0),
    });
  };

  const timer = setInterval(() => kickOff('interval'), intervalMs);
  if (typeof timer.unref === 'function') timer.unref();

  if (runOnStart) {
    setTimeout(() => kickOff('startup'), 15000);
  }

  return { enabled: true, intervalMs };
}

module.exports = {
  startProdAllSuitesScheduler,
  queueScheduledFailRetry,
  postScheduledRun,
  timeoutForAttempt,
  actionTimeoutForAttempt,
  navigationTimeoutForAttempt,
  isChainActive,
  MAX_SCHEDULE_RETRY_ATTEMPT,
};
