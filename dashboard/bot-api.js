/**
 * Teams bot automation API — contract for Q2T Teams bot + B2B jira-teams-bot:
 *   POST /api/bot/trigger  { message, callbackUrl }
 *   GET  /api/bot/status/:jobId
 *   GET  /api/bot/results/:jobId
 *   GET  /api/bot/help
 * On run complete → POST callbackUrl with Adaptive-Card-ready payload.
 */

const path = require('path');
const { getCuratedFunnelSuites } = require('./test-suite-discovery');

try {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
} catch {
  /* optional */
}

/** @type {Map<string, object>} jobId → job meta */
const botJobs = new Map();
/** @type {Map<string, string>} testId → jobId */
const testIdToJobId = new Map();

function publicBaseUrl(port) {
  const base = (process.env.DASHBOARD_PUBLIC_URL || process.env.AUTOMATION_PUBLIC_URL || '').trim();
  if (base) return base.replace(/\/$/, '');
  return `http://127.0.0.1:${port || process.env.PORT || 8001}`;
}

function formatDuration(seconds) {
  if (seconds == null || Number.isNaN(Number(seconds))) return null;
  const s = Math.max(0, Math.round(Number(seconds)));
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

function pickFailureSnippet(testData) {
  const errors = Array.isArray(testData?.error) ? testData.error : [];
  for (let i = errors.length - 1; i >= 0; i--) {
    const line = String(errors[i] || '').replace(/\u001b\[[0-9;]*m/g, '');
    if (/SOFT FAIL|Error:|FAILED|Timeout|expect\(/i.test(line)) {
      return line.slice(0, 400);
    }
  }
  if (errors.length) {
    return String(errors[errors.length - 1]).replace(/\u001b\[[0-9;]*m/g, '').slice(0, 400);
  }
  return '';
}

function suiteKeysByService(service) {
  const curated = getCuratedFunnelSuites();
  return Object.entries(curated)
    .filter(([, s]) => s.service === service)
    .map(([k]) => k);
}

function allCuratedSuiteKeys() {
  return Object.keys(getCuratedFunnelSuites());
}

/**
 * Map NL Teams message → dashboard run options.
 *
 * Examples:
 *   run prod all
 *   run uat flights
 *   run production hotels
 *   run prod dom flight
 *   run uat int official
 *   run staging hotel listing
 */
function parseAutomationMessage(message) {
  const t = String(message || '').toLowerCase();

  let environment = 'uat';
  if (/\bprod(uction)?\b/.test(t)) environment = 'production';
  else if (/\bstaging\b/.test(t)) environment = 'staging';
  else if (/\buat\b/.test(t)) environment = 'uat';

  /** @type {string} */
  let testSuite = 'mybiz-int-funnel';
  /** @type {string[]|undefined} */
  let testSuites;

  const wantsAll =
    /\b(all|everything|full)\b/.test(t) ||
    /\brun\s+all\b/.test(t) ||
    /\ball\s+suites?\b/.test(t);

  if (wantsAll) {
    testSuite = 'all';
    testSuites = undefined;
  } else if (/\bflights?\b/.test(t) && !/\b(dom|domestic|int|international|personal|official)\b/.test(t)) {
    // "run prod flights" → every flight suite
    testSuites = suiteKeysByService('flights');
    testSuite = testSuites[0] || 'mybiz-int-funnel';
  } else if (/\bhotels?\b/.test(t) && !/\b(listing|details|review|personal)\b/.test(t)) {
    testSuites = suiteKeysByService('hotels');
    testSuite = testSuites[0] || 'mybiz-dom-hotel-funnel';
  } else if (
    /\bhotel.?int.?personal\b/.test(t) ||
    (/\bpersonal\b/.test(t) && /\b(hotel|stay)\b/.test(t) && /\b(int|international|dubai)\b/.test(t))
  ) {
    testSuite = 'personal-travel-int-hotel';
  } else if (/\bpersonal\b/.test(t) && /\b(hotel|stay)\b/.test(t)) {
    testSuite = 'personal-travel-hotel';
  } else if (/\bpersonal\b/.test(t) && /\b(dom|domestic)\b/.test(t)) {
    testSuite = 'personal-travel-dom-flight';
  } else if (/\bpersonal\b/.test(t) || /\bpersonal.?travel\b/.test(t)) {
    testSuite = 'personal-travel-int-flight';
  } else if (
    /\bhotel.?dom.?funnel.?pages\b/.test(t) ||
    /\bhotel.?pages\b/.test(t) ||
    /\bhotel.?(listing|details|review)\b/.test(t)
  ) {
    // Former listing/details/reviews/review-page suites merged here
    testSuite = 'hotel-dom-funnel-pages';
  } else if (/\bhotel\b/.test(t) && !/\bint(ernational)?\b/.test(t)) {
    testSuite = 'mybiz-dom-hotel-funnel';
  } else if (/\b(dom|domestic)\b/.test(t) && /\b(flight|flights|official|q2t)\b/.test(t)) {
    testSuite = 'q2t-dom-flight';
  } else if (/\b(int|international|mybiz.?int|official)\b/.test(t)) {
    testSuite = 'mybiz-int-funnel';
  }

  if (!testSuites && testSuite !== 'all') {
    testSuites = [testSuite];
  }

  const headed = /\bheaded\b/.test(t);
  return {
    environment,
    browser: 'chromium',
    testSuite,
    ...(testSuites ? { testSuites } : {}),
    workers: '1',
    retries: '1',
    headed,
    generateAllure: true,
  };
}

function botHelpPayload() {
  const curated = getCuratedFunnelSuites();
  const suites = Object.entries(curated).map(([key, s]) => ({
    key,
    name: s.name,
    service: s.service,
  }));
  return {
    success: true,
    deployHint: publicBaseUrl(process.env.PORT || 8001),
    schedule: {
      prodAllEveryHours: process.env.SCHEDULE_PROD_ALL_HOURS || '1',
      enabled: process.env.SCHEDULE_PROD_ALL_ENABLED === 'true',
    },
    phrases: [
      'run prod all',
      'run uat all',
      'run prod flights',
      'run uat hotels',
      'run prod dom flight',
      'run production int official',
      'run uat personal travel',
      'run staging hotel listing',
      'help',
    ],
    suites,
  };
}

function buildResultPayload(job, testData) {
  const port = process.env.PORT || 8001;
  const base = publicBaseUrl(port);
  const progress = testData?.progress || {};
  const passed = progress.passed ?? 0;
  const failed = progress.failed ?? 0;
  const total = progress.total ?? passed + failed;
  const status =
    testData?.status === 'completed'
      ? 'completed'
      : testData?.status === 'running'
        ? 'running'
        : 'failed';
  const result =
    status === 'running' ? 'running' : status === 'completed' && failed === 0 ? 'passed' : 'failed';
  const failure = pickFailureSnippet(testData);
  const reportPath =
    testData?.htmlReportPath ||
    (testData?.id ? `/playwright-report/archived/${testData.id}/index.html` : null);

  return {
    success: status !== 'failed' || total > 0,
    jobId: job.jobId,
    suite: job.suite,
    status,
    result,
    message:
      status === 'running'
        ? `Automation running: ${job.suite}`
        : result === 'passed'
          ? `Automation passed: ${job.suite}`
          : `Automation failed: ${job.suite}`,
    summary: {
      testSuite: testData?.suiteName || job.suite,
      status: result === 'passed' ? 'PASSED' : result === 'running' ? 'RUNNING' : 'FAILED',
      stepsPassed: total ? `${passed}/${total}` : String(passed),
      duration: formatDuration(testData?.duration),
    },
    links: {
      dashboard: base,
      report: reportPath ? `${base}${reportPath.startsWith('/') ? '' : '/'}${reportPath}` : base,
      jobDetails: `${base}/api/bot/results/${encodeURIComponent(job.jobId)}`,
    },
    details: {
      failedStep: failure || undefined,
      errors: failure ? [failure] : [],
      environment: testData?.environment || job.environment,
      browser: testData?.browser || 'chromium',
      testId: testData?.id || job.testId,
    },
  };
}

async function postCallback(job, payload) {
  const url = (job.callbackUrl || '').trim();
  if (!url) {
    console.log(`[BOT API] No callbackUrl for job ${job.jobId} — skip Teams callback`);
    return { skipped: true };
  }
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    });
    const text = await res.text().catch(() => '');
    if (!res.ok) {
      console.error(
        `[BOT API] Callback failed job=${job.jobId} HTTP ${res.status}: ${text.slice(0, 300)}`
      );
      return { ok: false, status: res.status };
    }
    console.log(`[BOT API] Callback OK job=${job.jobId} → ${url}`);
    return { ok: true, status: res.status };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[BOT API] Callback error job=${job.jobId}: ${msg}`);
    return { ok: false, error: msg };
  }
}

async function notifyBotJobsOnComplete(testData) {
  if (!testData?.id) return;
  const jobId = testIdToJobId.get(testData.id);
  if (!jobId) return;
  const job = botJobs.get(jobId);
  if (!job) return;

  job.status = testData.status === 'completed' ? 'completed' : 'failed';
  job.endTime = testData.endTime || new Date().toISOString();
  job.testDataSnapshot = {
    id: testData.id,
    status: testData.status,
    suiteName: testData.suiteName,
    environment: testData.environment,
    browser: testData.browser,
    duration: testData.duration,
    progress: testData.progress,
    htmlReportPath: testData.htmlReportPath,
    error: Array.isArray(testData.error) ? testData.error.slice(-20) : [],
  };

  const payload = buildResultPayload(job, { ...testData, ...job.testDataSnapshot });
  job.resultPayload = payload;
  await postCallback(job, payload);
}

function registerBotRoutes(app, { port, getTestById }) {
  app.get('/api/bot/help', (_req, res) => {
    res.json(botHelpPayload());
  });

  app.post('/api/bot/trigger', async (req, res) => {
    try {
      const message = String(req.body?.message || req.body?.query || '').trim();
      const callbackUrl = String(req.body?.callbackUrl || req.body?.callback_url || '').trim();
      if (!message) {
        return res.status(400).json({ success: false, message: 'message is required' });
      }

      if (/^(help|\?|commands)$/i.test(message.trim())) {
        return res.status(200).json(botHelpPayload());
      }

      const runOpts = parseAutomationMessage(message);
      const listenPort = port || process.env.PORT || 8001;
      const base = publicBaseUrl(listenPort);

      console.log('[BOT API] trigger', {
        preview: message.slice(0, 120),
        suite: runOpts.testSuite,
        suites: runOpts.testSuites,
        env: runOpts.environment,
        callbackUrl: callbackUrl || '(none)',
      });

      const runRes = await fetch(`http://127.0.0.1:${listenPort}/api/test/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(runOpts),
      });
      const runBody = await runRes.json().catch(() => ({}));
      if (!runRes.ok || !runBody.testId) {
        return res.status(runRes.status || 500).json({
          success: false,
          message: runBody.error || runBody.message || 'Failed to start test run',
          detail: runBody,
        });
      }

      const jobId = `job_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      const suiteLabel =
        runOpts.testSuite === 'all'
          ? 'all'
          : Array.isArray(runOpts.testSuites) && runOpts.testSuites.length > 1
            ? `${runOpts.testSuites.length} suites`
            : runOpts.testSuite;
      const job = {
        jobId,
        testId: runBody.testId,
        suite: suiteLabel,
        environment: runOpts.environment,
        message,
        callbackUrl,
        status: 'running',
        startTime: new Date().toISOString(),
        resultPayload: null,
      };
      botJobs.set(jobId, job);
      testIdToJobId.set(runBody.testId, jobId);

      return res.status(200).json({
        success: true,
        jobId,
        suite: suiteLabel,
        status: 'running',
        message: `Automation started: ${suiteLabel} (${runOpts.environment})`,
        testId: runBody.testId,
        links: {
          dashboard: base,
          jobDetails: `${base}/api/bot/results/${encodeURIComponent(jobId)}`,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[BOT API] trigger error:', msg);
      return res.status(500).json({ success: false, message: msg });
    }
  });

  app.get('/api/bot/status/:jobId', (req, res) => {
    const job = botJobs.get(req.params.jobId);
    if (!job) {
      return res.status(404).json({ success: false, message: 'job not found', status: 'unknown' });
    }
    const testData = typeof getTestById === 'function' ? getTestById(job.testId) : null;
    const liveStatus = testData?.status || job.status;
    return res.json({
      success: true,
      jobId: job.jobId,
      suite: job.suite,
      status: liveStatus === 'completed' ? 'completed' : liveStatus === 'failed' ? 'failed' : 'running',
      message: job.message,
      testId: job.testId,
    });
  });

  app.get('/api/bot/results/:jobId', (req, res) => {
    const job = botJobs.get(req.params.jobId);
    if (!job) {
      return res.status(404).json({ success: false, message: 'job not found' });
    }
    const testData =
      job.testDataSnapshot ||
      (typeof getTestById === 'function' ? getTestById(job.testId) : null) ||
      {};
    const payload = job.resultPayload || buildResultPayload(job, testData);
    return res.json(payload);
  });

  console.log(
    '[BOT API] Routes: POST /api/bot/trigger, GET /api/bot/status|results|help'
  );
}

module.exports = {
  registerBotRoutes,
  notifyBotJobsOnComplete,
  parseAutomationMessage,
  buildResultPayload,
  allCuratedSuiteKeys,
  botHelpPayload,
};
