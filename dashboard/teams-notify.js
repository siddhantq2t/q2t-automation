/**
 * Microsoft Teams Incoming Webhook notifier (same pattern as B2B-AI-Agent EC2 status).
 * Set TEAMS_WEBHOOK_URL to enable. Optional DASHBOARD_PUBLIC_URL for report links.
 *
 * Fail-only defaults (anti-spam):
 * - Started cards: off (TEAMS_NOTIFY_STARTED=true to enable)
 * - Complete cards: failures only (TEAMS_NOTIFY_ON_PASS=true for every green)
 * - Recovery: after a failure card was posted, next scheduled pass posts
 *   a one-shot "healthy again" card (then silent until the next failure)
 * - Deploy first-run: when container/image identity changes, the first completed
 *   notify (pass or fail) posts a workflow card; later greens stay silent
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const { URL } = require('url');
const { getCuratedFunnelSuites } = require('./test-suite-discovery');

try {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
  require('dotenv').config({ path: path.join(__dirname, '..', '.env.uat') });
} catch {
  /* optional */
}

const PORT = process.env.PORT || 3002;
const HEALTH_STATE_FILE = path.join(__dirname, 'teams-health-state.json');

function getWebhookUrl() {
  // Opt-in: must set TEAMS_NOTIFY_ENABLED=true (off while refining automation)
  const enabled =
    process.env.TEAMS_NOTIFY_ENABLED === 'true' || process.env.TEAMS_NOTIFY_ENABLED === '1';
  if (!enabled) return null;
  const url = (process.env.TEAMS_WEBHOOK_URL || process.env.TEAMS_WEBHOOK || '').trim();
  return url || null;
}

function getPublicBaseUrl() {
  const base = (process.env.DASHBOARD_PUBLIC_URL || process.env.TEAMS_REPORT_BASE_URL || '').trim();
  if (base) return base.replace(/\/$/, '');
  return `http://localhost:${PORT}`;
}

function formatDuration(seconds) {
  if (seconds == null || Number.isNaN(Number(seconds))) return 'n/a';
  const s = Math.max(0, Math.round(Number(seconds)));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${rem}s`;
}

/** ISO timestamps → IST wall clock for Teams cards (container TZ is often UTC). */
function formatIst(iso) {
  if (!iso) return 'n/a';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'n/a';
  const tz = process.env.DISPLAY_TIMEZONE || 'Asia/Kolkata';
  return (
    d.toLocaleString('en-GB', {
      timeZone: tz,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }) + ' IST'
  );
}

function isNoiseStderr(line) {
  return /NO_COLOR|FORCE_COLOR|ExperimentalWarning|DeprecationWarning|trace-warnings|--trace-deprecation/i.test(
    line
  );
}

function stripAnsi(s) {
  return String(s || '').replace(/\u001b\[[0-9;]*m/g, '');
}

function pickFailureSnippet(testData) {
  const errors = Array.isArray(testData.error) ? testData.error : [];
  for (let i = errors.length - 1; i >= 0; i--) {
    const line = String(errors[i] || '');
    if (isNoiseStderr(line)) continue;
    if (/SOFT FAIL|Error:|FAILED|Timeout|expect\(/i.test(line)) {
      return stripAnsi(line).slice(0, 280);
    }
  }
  return '';
}

/** Short why label for ownership triage. */
function classifyFailureReason(message) {
  const m = String(message || '');
  if (/timeout|exceeded|Test timeout|Timeout \d+ms exceeded/i.test(m)) return 'Timeout';
  if (/expect\(|AssertionError|toBeVisible|toHaveURL|toContain/i.test(m)) return 'Assert';
  if (/locator\.|strict mode violation|element\(s\) not found|waiting for locator/i.test(m))
    return 'Locator';
  if (/net::|ECONNREFUSED|ENOTFOUND|API|HTTP [45]\d\d|fetch failed/i.test(m)) return 'API/Network';
  if (/login|auth|password|unauthorized|403|401/i.test(m)) return 'Auth';
  return 'Error';
}

function cleanErrorMessage(message) {
  return stripAnsi(message)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
}

function mapFileToSuite(filePath) {
  // Playwright JSON reports spec.file relative to testDir (`ui/funnel/x.spec.ts`)
  const norm = String(filePath || '').replace(/\\/g, '/').replace(/^(\.\/)?tests\//, '');
  const curated = getCuratedFunnelSuites();
  for (const [key, suite] of Object.entries(curated)) {
    const suitePath = String(suite.path || '').replace(/\\/g, '/').replace(/^(\.\/)?tests\//, '');
    if (suitePath && (norm === suitePath || norm.endsWith(`/${suitePath}`))) {
      return {
        key,
        name: suite.name || key,
        service: suite.service || 'unknown',
        serviceLabel: suite.serviceLabel || suite.service || 'Unknown',
      };
    }
  }
  const base = path.basename(norm) || 'unknown.spec.ts';
  return {
    key: base,
    name: base,
    service: 'unknown',
    serviceLabel: 'Unknown',
  };
}

/** Walk Playwright JSON reporter suites (nested). */
function walkPlaywrightSuites(suites, parentTitles, out) {
  if (!Array.isArray(suites)) return;
  for (const suite of suites) {
    const isFileNode = suite.file && suite.title === suite.file;
    const titles = [...parentTitles, isFileNode ? null : suite.title].filter(Boolean);
    for (const spec of suite.specs || []) {
      const file = spec.file || suite.file || '';
      for (const test of spec.tests || []) {
        for (const result of test.results || []) {
          if (result.status !== 'failed' && result.status !== 'timedOut') continue;
          const errObj = result.error || (result.errors && result.errors[0]) || {};
          const msg =
            errObj.message || errObj.value || (typeof errObj === 'string' ? errObj : '') || 'Test failed';
          out.push({
            file,
            title: [...titles, spec.title, test.title].filter(Boolean).join(' › '),
            error: cleanErrorMessage(msg),
            reason: classifyFailureReason(msg),
            status: result.status,
          });
        }
      }
    }
    if (suite.suites?.length) walkPlaywrightSuites(suite.suites, titles, out);
  }
}

/**
 * Build suite/LOB failure breakdown from this run's results.json (+ stderr fallback).
 * @returns {{ items: object[], byService: object[], summaryLine: string }}
 */
function collectFailureBreakdown(testData) {
  const raw = [];
  const resultsCandidates = [];
  if (testData?.outputDir) {
    resultsCandidates.push(path.join(__dirname, '..', testData.outputDir, 'results.json'));
  }
  if (testData?.id) {
    resultsCandidates.push(
      path.join(__dirname, '..', 'test-results-runs', testData.id, 'results.json')
    );
  }
  resultsCandidates.push(path.join(__dirname, '..', 'test-results', 'results.json'));

  for (const resultsFile of resultsCandidates) {
    if (!fs.existsSync(resultsFile)) continue;
    try {
      const results = JSON.parse(fs.readFileSync(resultsFile, 'utf8'));
      walkPlaywrightSuites(results.suites || [], [], raw);
      if (raw.length) break;
    } catch (e) {
      console.warn(`[TEAMS] results.json parse failed (${resultsFile}): ${e.message}`);
    }
  }

  const items = [];
  const seen = new Set();
  for (const row of raw) {
    const suite = mapFileToSuite(row.file);
    const key = `${suite.key}|${row.title}|${row.error}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      ...suite,
      testTitle: row.title,
      error: row.error,
      reason: row.reason,
      status: row.status,
    });
  }

  // Fallback: single snippet when JSON missing
  if (!items.length) {
    const snippet = pickFailureSnippet(testData);
    if (snippet) {
      const suiteName = testData.suiteName || testData.testSuite || 'Unknown suite';
      items.push({
        key: String(testData.testSuite || 'unknown'),
        name: suiteName,
        service: 'unknown',
        serviceLabel: 'Unknown',
        testTitle: suiteName,
        error: snippet,
        reason: classifyFailureReason(snippet),
        status: 'failed',
      });
    }
  }

  /** @type {Map<string, { serviceLabel: string, suites: Map<string, object> }>} */
  const byServiceMap = new Map();
  for (const item of items) {
    if (!byServiceMap.has(item.serviceLabel)) {
      byServiceMap.set(item.serviceLabel, { serviceLabel: item.serviceLabel, suites: new Map() });
    }
    const svc = byServiceMap.get(item.serviceLabel);
    if (!svc.suites.has(item.key)) {
      svc.suites.set(item.key, {
        key: item.key,
        name: item.name,
        reasons: new Set(),
        failures: [],
      });
    }
    const suiteEntry = svc.suites.get(item.key);
    suiteEntry.reasons.add(item.reason);
    if (suiteEntry.failures.length < 3) {
      suiteEntry.failures.push({
        testTitle: item.testTitle,
        error: item.error,
        reason: item.reason,
      });
    }
  }

  const byService = [...byServiceMap.values()].map((svc) => ({
    serviceLabel: svc.serviceLabel,
    suites: [...svc.suites.values()].map((s) => ({
      key: s.key,
      name: s.name,
      reasons: [...s.reasons],
      failures: s.failures,
    })),
  }));

  const summaryParts = [];
  for (const svc of byService) {
    for (const s of svc.suites) {
      summaryParts.push(`${svc.serviceLabel}/${s.name} (${s.reasons.join(', ')})`);
    }
  }

  return {
    items: items.slice(0, 12),
    byService,
    summaryLine: summaryParts.slice(0, 8).join('; ') || '',
  };
}

function attachFailureBreakdown(testData) {
  if (!testData) return testData;
  if (testData.status === 'completed' || testData.status === 'passed') return testData;
  try {
    testData.failureBreakdown = collectFailureBreakdown(testData);
  } catch (e) {
    console.warn(`[TEAMS] failure breakdown: ${e.message}`);
    testData.failureBreakdown = { items: [], byService: [], summaryLine: '' };
  }
  return testData;
}

function buildAdaptiveCard(testData) {
  const status = testData.status === 'completed' ? 'PASSED' : String(testData.status || 'UNKNOWN').toUpperCase();
  const statusColor = status === 'PASSED' ? 'Good' : status === 'FAILED' ? 'Attention' : 'Warning';
  const progress = testData.progress || {};
  const passed = progress.passed ?? 0;
  const failed = progress.failed ?? 0;
  const total = progress.total ?? passed + failed;
  const suite = testData.suiteName || testData.testSuite || 'n/a';
  const env = testData.envName || testData.environment || 'n/a';
  const browser = testData.browserName || testData.browser || 'n/a';
  const displayName = testData.displayName || testData.id || 'Q2T Automation Run';
  // Only surface break text for failed/stopped runs — Node STDERR warnings are not failures.
  const failure =
    status === 'PASSED' || status === 'COMPLETED' ? '' : pickFailureSnippet(testData);

  const breakdown =
    testData.failureBreakdown ||
    (status === 'PASSED' || status === 'COMPLETED' ? null : collectFailureBreakdown(testData));

  const reportPath =
    testData.htmlReportPath ||
    (testData.id ? `/playwright-report/archived/${testData.id}/index.html` : '/playwright-report/index.html');
  const reportUrl = `${getPublicBaseUrl()}${reportPath.startsWith('/') ? '' : '/'}${reportPath}`;

  const facts = [
    { title: 'Suite', value: String(suite) },
    { title: 'Environment', value: String(env) },
    { title: 'Browser', value: String(browser) },
    { title: 'Started', value: formatIst(testData.startTime) },
    { title: 'Finished', value: formatIst(testData.endTime) },
    { title: 'Result', value: `${status} (${passed}/${total} passed, ${failed} failed)` },
    { title: 'Duration', value: formatDuration(testData.duration) },
  ];

  if (testData.scheduleRetryAttempt != null && Number(testData.scheduleRetryAttempt) > 0) {
    facts.push({
      title: 'Retry attempt',
      value: String(testData.scheduleRetryAttempt),
    });
  }

  if (breakdown?.summaryLine) {
    facts.push({ title: 'Broken', value: breakdown.summaryLine.slice(0, 400) });
  }

  if (testData.mobileStatus) {
    facts.push({
      title: 'Mobile',
      value: `${testData.mobileStatus} (${formatDuration(testData.mobileDuration)})`,
    });
  }

  const body = [
    {
      type: 'TextBlock',
      text: 'Q2T Automation Report',
      weight: 'Bolder',
      size: 'Large',
    },
    {
      type: 'TextBlock',
      text: displayName,
      wrap: true,
      spacing: 'Small',
      isSubtle: true,
    },
    {
      type: 'TextBlock',
      text: status,
      weight: 'Bolder',
      color: statusColor,
      size: 'Medium',
      spacing: 'Medium',
    },
    {
      type: 'FactSet',
      facts,
      spacing: 'Medium',
    },
  ];

  if (breakdown?.byService?.length) {
    body.push({
      type: 'TextBlock',
      text: 'What broke (LOB / suite / why)',
      weight: 'Bolder',
      spacing: 'Medium',
    });
    for (const svc of breakdown.byService) {
      body.push({
        type: 'TextBlock',
        text: `LOB: ${svc.serviceLabel}`,
        weight: 'Bolder',
        color: 'Attention',
        spacing: 'Small',
      });
      for (const s of svc.suites) {
        body.push({
          type: 'TextBlock',
          text: `• ${s.name} — ${s.reasons.join(', ')}`,
          wrap: true,
          weight: 'Bolder',
          spacing: 'None',
          size: 'Small',
        });
        for (const f of s.failures) {
          body.push({
            type: 'TextBlock',
            text: `  ↳ [${f.reason}] ${f.testTitle}: ${f.error}`,
            wrap: true,
            spacing: 'None',
            size: 'Small',
            isSubtle: true,
          });
        }
      }
    }
  } else if (failure) {
    body.push({
      type: 'TextBlock',
      text: `Failure: ${failure}`,
      wrap: true,
      color: 'Attention',
      spacing: 'Medium',
      size: 'Small',
    });
  }

  body.push({
    type: 'TextBlock',
    text: `[Open HTML report](${reportUrl})`,
    wrap: true,
    spacing: 'Medium',
  });

  // Plain `text` required by Power Automate "Send webhook alerts to a chat"
  // template (Attachments-is-null / text branch). Adaptive-only payloads often
  // return HTTP 202 but never appear in the group chat.
  const breakLines = [];
  if (breakdown?.byService?.length) {
    for (const svc of breakdown.byService) {
      for (const s of svc.suites) {
        const first = s.failures[0];
        breakLines.push(
          `${svc.serviceLabel} | ${s.name} | why=${s.reasons.join('+')}` +
            (first ? ` | ${first.error}` : '')
        );
      }
    }
  } else if (failure) {
    breakLines.push(`Break: ${failure}`);
  }

  const textSummary = [
    `Q2T ${status}: ${suite}`,
    `Env=${env} Browser=${browser} ${passed}/${total} passed`,
    breakLines.length ? `Broken:\n${breakLines.slice(0, 8).join('\n')}` : null,
    `Report: ${reportUrl}`,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    type: 'message',
    text: textSummary,
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body,
          msteams: { width: 'Full' },
        },
      },
    ],
  };
}

function buildStartedCard(testData) {
  const suite = testData.suiteName || testData.testSuite || 'n/a';
  const env = testData.envName || testData.environment || 'n/a';
  const browser = testData.browserName || testData.browser || 'n/a';
  const displayName = testData.displayName || testData.id || 'Q2T Automation Run';
  const dash = getPublicBaseUrl();
  const textSummary = [
    `Q2T STARTED: ${suite}`,
    `Env=${env} Browser=${browser}`,
    `Dashboard: ${dash}`,
  ].join('\n');

  return {
    type: 'message',
    text: textSummary,
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body: [
            {
              type: 'TextBlock',
              text: '🚀 Q2T Automation Started',
              weight: 'Bolder',
              size: 'Large',
              color: 'Accent',
            },
            {
              type: 'TextBlock',
              text: displayName,
              wrap: true,
              spacing: 'Small',
              isSubtle: true,
            },
            {
              type: 'FactSet',
              facts: [
                { title: 'Suite', value: String(suite) },
                { title: 'Environment', value: String(env) },
                { title: 'Browser', value: String(browser) },
                { title: 'Started', value: formatIst(testData.startTime) },
                { title: 'Status', value: 'RUNNING' },
              ],
              spacing: 'Medium',
            },
            {
              type: 'TextBlock',
              text: `Results post here when the run finishes. [Open dashboard](${dash})`,
              wrap: true,
              spacing: 'Medium',
              size: 'Small',
            },
          ],
          msteams: { width: 'Full' },
        },
      },
    ],
  };
}

async function postTeamsPayload(payload, logPrefix, okLabel) {
  const webhook = getWebhookUrl();
  if (!webhook) {
    console.log(`[${logPrefix}] Teams notify skipped (TEAMS_WEBHOOK_URL not set)`);
    return { skipped: true };
  }
  try {
    // Node default fetch/HTTP2 to Power Platform times out on this network;
    // curl/HTTP/1.1 succeeds. Force HTTP/1.1.
    const { status, text } = await postWebhookHttp1(webhook, payload);
    if (status < 200 || status >= 300) {
      console.error(`[${logPrefix}] Teams notify failed HTTP ${status}: ${text.slice(0, 300)}`);
      return { ok: false, status, body: text };
    }
    console.log(`[${logPrefix}] ${okLabel}`);
    return { ok: true, status };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const cause = err instanceof Error && err.cause ? ` (${err.cause.code || err.cause})` : '';
    console.error(`[${logPrefix}] Teams notify error: ${msg}${cause}`);
    return { ok: false, error: msg };
  }
}

function isFailedStatus(status) {
  const s = String(status || '').toLowerCase();
  return s === 'failed' || s === 'stopped' || s === 'error' || s === 'timedout';
}

function readHealthState() {
  try {
    const raw = fs.readFileSync(HEALTH_STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : { awaitingRecovery: false };
  } catch {
    return { awaitingRecovery: false };
  }
}

function writeHealthState(state) {
  try {
    fs.writeFileSync(HEALTH_STATE_FILE, JSON.stringify(state, null, 2));
  } catch (e) {
    console.warn(`[TEAMS] health state write failed: ${e.message}`);
  }
}

function isAwaitingRecovery() {
  return Boolean(readHealthState().awaitingRecovery);
}

/** After a failure card is posted — next scheduled green may announce recovery. */
function markAwaitingRecovery(testData) {
  const prev = readHealthState();
  writeHealthState({
    ...prev,
    awaitingRecovery: true,
    lastFailureId: testData?.id || null,
    lastFailureAt: testData?.endTime || new Date().toISOString(),
    suite: testData?.suiteName || testData?.testSuite || null,
  });
  console.log(
    `[TEAMS] Awaiting recovery (lastFailureId=${testData?.id || 'n/a'}) — next scheduled pass posts healthy card`
  );
}

function clearAwaitingRecovery(why) {
  const prev = readHealthState();
  writeHealthState({
    ...prev,
    awaitingRecovery: false,
    clearedAt: new Date().toISOString(),
    clearedWhy: why || 'recovered',
  });
  console.log(`[TEAMS] Recovery flag cleared (${why || 'recovered'})`);
}

/**
 * Identity of the running deploy. Prefer explicit image env; fall back to Docker
 * container hostname (changes when the container is recreated for a new image).
 */
function getDeployIdentity() {
  const explicit = (
    process.env.Q2T_IMAGE ||
    process.env.DOCKER_IMAGE ||
    process.env.IMAGE_NAME ||
    ''
  ).trim();
  if (explicit) return explicit;
  return String(process.env.HOSTNAME || 'unknown').trim() || 'unknown';
}

function isDeployFirstRunPending(deployId = getDeployIdentity()) {
  const state = readHealthState();
  return state.lastAnnouncedDeployId !== deployId;
}

function markDeployAnnounced(deployId, testId) {
  const prev = readHealthState();
  writeHealthState({
    ...prev,
    lastAnnouncedDeployId: deployId,
    lastDeployAnnouncedAt: new Date().toISOString(),
    lastDeployAnnounceTestId: testId || null,
  });
  console.log(`[TEAMS] Deploy first-run announced for ${deployId}`);
}

function buildDeployWorkflowCard(testData, deployId) {
  const failed = isFailedStatus(testData.status);
  const status = failed ? 'FAILED' : 'PASSED';
  const statusColor = failed ? 'Attention' : 'Good';
  const suite = testData.suiteName || testData.testSuite || 'n/a';
  const env = testData.envName || testData.environment || 'n/a';
  const browser = testData.browserName || testData.browser || 'n/a';
  const progress = testData.progress || {};
  const passed = progress.passed ?? 0;
  const failedCount = progress.failed ?? 0;
  const total = progress.total ?? passed + failedCount;
  const displayName = testData.displayName || testData.id || 'Q2T Automation Run';
  const reportPath =
    testData.htmlReportPath ||
    (testData.id ? `/playwright-report/archived/${testData.id}/index.html` : '/playwright-report/index.html');
  const reportUrl = `${getPublicBaseUrl()}${reportPath.startsWith('/') ? '' : '/'}${reportPath}`;

  const breakdown =
    testData.failureBreakdown ||
    (failed ? collectFailureBreakdown(testData) : null);

  const facts = [
    { title: 'Workflow', value: 'First run after new image/container deploy' },
    { title: 'Deploy', value: String(deployId).slice(0, 120) },
    { title: 'Suite', value: String(suite) },
    { title: 'Environment', value: String(env) },
    { title: 'Browser', value: String(browser) },
    { title: 'Finished', value: formatIst(testData.endTime) },
    { title: 'Result', value: `${status} (${passed}/${total} passed, ${failedCount} failed)` },
    { title: 'Duration', value: formatDuration(testData.duration) },
  ];
  if (breakdown?.summaryLine) {
    facts.push({ title: 'Broken', value: breakdown.summaryLine.slice(0, 400) });
  }

  const textSummary = [
    `Q2T DEPLOY FIRST RUN — ${status}`,
    `Deploy=${deployId}`,
    `Suite=${suite} Env=${env} ${passed}/${total} passed`,
    breakdown?.summaryLine ? `Broken: ${breakdown.summaryLine}` : null,
    `Report: ${reportUrl}`,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    type: 'message',
    text: textSummary,
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body: [
            {
              type: 'TextBlock',
              text: 'Q2T Automation — Deploy workflow',
              weight: 'Bolder',
              size: 'Large',
            },
            {
              type: 'TextBlock',
              text: displayName,
              wrap: true,
              spacing: 'Small',
              isSubtle: true,
            },
            {
              type: 'TextBlock',
              text: `FIRST RUN AFTER DEPLOY — ${status}`,
              weight: 'Bolder',
              color: statusColor,
              size: 'Medium',
              spacing: 'Medium',
            },
            {
              type: 'TextBlock',
              text: failed
                ? 'New image/container first run failed. Later greens stay silent until recovery; fails still alert after retries.'
                : 'New image/container first run passed. Later successful runs stay silent (fail-only + recovery).',
              wrap: true,
              spacing: 'Small',
            },
            {
              type: 'FactSet',
              facts,
              spacing: 'Medium',
            },
            {
              type: 'TextBlock',
              text: `[Open HTML report](${reportUrl})`,
              wrap: true,
              spacing: 'Medium',
            },
          ],
          msteams: { width: 'Full' },
        },
      },
    ],
  };
}

function buildRecoveryCard(testData) {
  const suite = testData.suiteName || testData.testSuite || 'n/a';
  const env = testData.envName || testData.environment || 'n/a';
  const browser = testData.browserName || testData.browser || 'n/a';
  const progress = testData.progress || {};
  const passed = progress.passed ?? 0;
  const failed = progress.failed ?? 0;
  const total = progress.total ?? passed + failed;
  const displayName = testData.displayName || testData.id || 'Q2T Automation Run';
  const prior = readHealthState();
  const reportPath =
    testData.htmlReportPath ||
    (testData.id ? `/playwright-report/archived/${testData.id}/index.html` : '/playwright-report/index.html');
  const reportUrl = `${getPublicBaseUrl()}${reportPath.startsWith('/') ? '' : '/'}${reportPath}`;

  const facts = [
    { title: 'Suite', value: String(suite) },
    { title: 'Environment', value: String(env) },
    { title: 'Browser', value: String(browser) },
    { title: 'Finished', value: formatIst(testData.endTime) },
    { title: 'Result', value: `HEALTHY (${passed}/${total} passed, ${failed} failed)` },
    { title: 'Duration', value: formatDuration(testData.duration) },
  ];
  if (prior.lastFailureId) {
    facts.push({ title: 'Recovered after', value: String(prior.lastFailureId) });
  }
  if (prior.lastFailureAt) {
    facts.push({ title: 'Prior failure', value: formatIst(prior.lastFailureAt) });
  }

  const textSummary = [
    'Q2T HEALTHY AGAIN — all working fine',
    `Suite=${suite} Env=${env} Browser=${browser} ${passed}/${total} passed`,
    prior.lastFailureId ? `Recovered after: ${prior.lastFailureId}` : null,
    `Report: ${reportUrl}`,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    type: 'message',
    text: textSummary,
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body: [
            {
              type: 'TextBlock',
              text: 'Q2T Automation Report',
              weight: 'Bolder',
              size: 'Large',
            },
            {
              type: 'TextBlock',
              text: displayName,
              wrap: true,
              spacing: 'Small',
              isSubtle: true,
            },
            {
              type: 'TextBlock',
              text: 'HEALTHY AGAIN',
              weight: 'Bolder',
              color: 'Good',
              size: 'Medium',
              spacing: 'Medium',
            },
            {
              type: 'TextBlock',
              text: 'All working fine — scheduled run recovered after the last Teams failure.',
              wrap: true,
              spacing: 'Small',
            },
            {
              type: 'FactSet',
              facts,
              spacing: 'Medium',
            },
            {
              type: 'TextBlock',
              text: `[Open HTML report](${reportUrl})`,
              wrap: true,
              spacing: 'Medium',
            },
          ],
          msteams: { width: 'Full' },
        },
      },
    ],
  };
}

/** Card when a run starts — off by default. Set TEAMS_NOTIFY_STARTED=true to enable. */
async function notifyTeamsTestStarted(testData, logPrefix = 'TEAMS') {
  if (!testData) return { skipped: true, reason: 'no testData' };
  const enabled =
    process.env.TEAMS_NOTIFY_STARTED === 'true' || process.env.TEAMS_NOTIFY_STARTED === '1';
  if (!enabled) {
    console.log(`[${logPrefix}] Teams start notify skipped (fail-only; set TEAMS_NOTIFY_STARTED=true)`);
    return { skipped: true, reason: 'started-disabled' };
  }
  return postTeamsPayload(buildStartedCard(testData), logPrefix, 'Teams start notify sent');
}

/**
 * Post run summary to Teams.
 * - Deploy first-run: one workflow card (pass or fail) when container/image identity is new
 * - Failures: always (when webhook on); marks awaiting-recovery
 * - Pass: silent unless TEAMS_NOTIFY_ON_PASS, OR scheduled pass while awaiting recovery
 * Intermediate schedule retries still deferred by server.js (suppressTeamsFail).
 * No-op if webhook unset. Never throws.
 */
async function notifyTeamsTestComplete(testData, logPrefix = 'TEAMS') {
  if (!testData) {
    return { skipped: true, reason: 'no testData' };
  }

  const failed = isFailedStatus(testData.status);
  if (failed) {
    attachFailureBreakdown(testData);
  }

  const deployId = getDeployIdentity();
  const deployFirstRun = isDeployFirstRunPending(deployId);

  // First completed notify after a new image/container — always post (pass or fail)
  if (deployFirstRun && getWebhookUrl()) {
    console.log(
      `[${logPrefix}] Deploy first-run card (deployId=${deployId}, status=${testData.status})`
    );
    const result = await postTeamsPayload(
      buildDeployWorkflowCard(testData, deployId),
      logPrefix,
      `Teams deploy-first-run notify sent (status=${testData.status})`
    );
    if (result?.ok) markDeployAnnounced(deployId, testData.id);
    if (failed) {
      markAwaitingRecovery(testData);
    } else if (isAwaitingRecovery()) {
      clearAwaitingRecovery(`deploy-first-pass:${testData.id}`);
    }
    return result;
  }

  if (failed) {
    const result = await postTeamsPayload(
      buildAdaptiveCard(testData),
      logPrefix,
      `Teams notify sent (status=${testData.status})`
    );
    // Remember for recovery even if webhook HTTP fails (card intended)
    if (getWebhookUrl()) markAwaitingRecovery(testData);
    return result;
  }

  const notifyPass =
    process.env.TEAMS_NOTIFY_ON_PASS === 'true' || process.env.TEAMS_NOTIFY_ON_PASS === '1';
  const recoveryEligible = Boolean(testData.scheduled) && isAwaitingRecovery();

  if (!notifyPass && !recoveryEligible) {
    console.log(
      `[${logPrefix}] Teams complete notify skipped (status=${testData.status}; fail-only)`
    );
    return { skipped: true, reason: 'pass-silent' };
  }

  if (recoveryEligible) {
    const result = await postTeamsPayload(
      buildRecoveryCard(testData),
      logPrefix,
      'Teams recovery (healthy again) notify sent'
    );
    if (result?.ok) clearAwaitingRecovery(`pass:${testData.id}`);
    return result;
  }

  return postTeamsPayload(
    buildAdaptiveCard(testData),
    logPrefix,
    `Teams notify sent (status=${testData.status})`
  );
}

function postWebhookHttp1(webhook, payload) {
  return new Promise((resolve, reject) => {
    const u = new URL(webhook);
    const body = JSON.stringify(payload);
    const req = https.request(
      {
        hostname: u.hostname,
        port: u.port || 443,
        path: `${u.pathname}${u.search}`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
        ALPNProtocols: ['http/1.1'],
        timeout: 20000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode || 0,
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('webhook timeout (20s)'));
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

module.exports = {
  notifyTeamsTestComplete,
  notifyTeamsTestStarted,
  buildAdaptiveCard,
  buildStartedCard,
  buildRecoveryCard,
  buildDeployWorkflowCard,
  collectFailureBreakdown,
  attachFailureBreakdown,
  isAwaitingRecovery,
  markAwaitingRecovery,
  clearAwaitingRecovery,
  getDeployIdentity,
  isDeployFirstRunPending,
  markDeployAnnounced,
  getWebhookUrl,
  getPublicBaseUrl,
};
