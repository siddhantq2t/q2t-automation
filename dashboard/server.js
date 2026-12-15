/**
 * Q2T Automation Control Dashboard Server
 * Web-based UI for controlling test execution
 */

const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const { spawn, exec, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

/**
 * On Linux/Docker without a usable display, --headed needs Xvfb.
 * Prefer long-lived DISPLAY from entrypoint; else wrap with xvfb-run.
 */
function isHeadedFlag(headed) {
  return headed === true || headed === 'true' || headed === 1 || headed === '1';
}

function resolveHeadedLaunch(command, args, headed, logPrefix = 'test', displayOverride = null) {
  if (!isHeadedFlag(headed)) {
    return { command, args };
  }

  const display =
    (displayOverride && String(displayOverride).trim()) ||
    (process.env.DISPLAY && String(process.env.DISPLAY).trim());
  const inDocker = fs.existsSync('/.dockerenv');

  if (display) {
    console.log(
      `[${logPrefix}] Headed mode ON — DISPLAY=${display}` +
        (displayOverride ? ' (per-run isolated session)' : '') +
        (inDocker ? ' [Docker]' : '')
    );
    return { command, args };
  }

  if (process.platform !== 'linux') {
    console.log(`[${logPrefix}] Headed mode ON (platform=${process.platform})`);
    return { command, args };
  }

  let xvfb = null;
  try {
    xvfb = execSync('which xvfb-run', { encoding: 'utf8' }).trim();
  } catch {
    xvfb = null;
  }

  if (xvfb) {
    console.log(`[${logPrefix}] Headed + no DISPLAY — wrapping with xvfb-run (${xvfb})`);
    return { command: xvfb, args: ['-a', command, ...args] };
  }

  console.warn(`[${logPrefix}] Headed requested but no DISPLAY / xvfb-run`);
  return { command, args };
}

// Import log cleanup utility
const { cleanupTestRunLogs, cleanupTestArtifacts, getLogStats } = require('./log-cleanup');

// Import failure analyzer
const { loadAndAnalyzeFailures } = require('./failure-analyzer');

// Import log parser
const { parseLogLine, parseTestProgress, extractLogSummary } = require('./log-parser');

// Import dynamic test suite discovery
const { discoverTestSuites, getSuiteServiceGroups } = require('./test-suite-discovery');

// Import test case discovery
const { getTestCasesForSuite } = require('./test-case-discovery');

// Per-user headed live view (isolated DISPLAY + noVNC port per concurrent user)
const {
  acquireLiveSession,
  releaseLiveSession,
  getLiveSessionForTest,
  poolInfo,
} = require('./live-session-pool');

// Teams: incoming webhook reports + bot chat trigger/callback (B2B-AI pattern)
const {
  notifyTeamsTestComplete,
  notifyTeamsTestStarted,
  attachFailureBreakdown,
} = require('./teams-notify');
const { registerBotRoutes, notifyBotJobsOnComplete } = require('./bot-api');
const { startProdAllSuitesScheduler, queueScheduledFailRetry } = require('./schedule-runner');

const app = express();
const PORT = process.env.PORT || 3002;

/** Webhook Adaptive Card when a run starts. */
async function notifyExternalChannelsOnStart(testData) {
  if (!testData?.id || testData.externalStartNotifySent) return;
  testData.externalStartNotifySent = true;
  try {
    await notifyTeamsTestStarted(testData, testData.id);
  } catch (e) {
    console.warn(`[${testData.id}] Teams start notify: ${e.message}`);
  }
}

/** Webhook Adaptive Card + bot callback after a run fully finishes. */
async function notifyExternalChannelsOnComplete(testData) {
  if (!testData?.id) return;
  if (testData.externalNotifySent) return;
  testData.externalNotifySent = true;
  // Parse which suites broke (+ LOB / why) before retry/Teams decisions
  try {
    attachFailureBreakdown(testData);
  } catch (e) {
    console.warn(`[${testData.id}] Failure breakdown: ${e.message}`);
  }
  // Suite fail-retry first — must not wait on Teams webhook (can hang on local nets)
  let deferredTeamsForRetry = false;
  try {
    deferredTeamsForRetry = Boolean(queueScheduledFailRetry(testData, PORT));
  } catch (e) {
    console.warn(`[${testData.id}] Schedule fail-retry queue: ${e.message}`);
  }
  // Scheduled fail chain: skip Teams until final retry also fails.
  // Scheduled pass while awaiting-recovery posts one healthy card (teams-notify).
  if (deferredTeamsForRetry || testData.suppressTeamsFail) {
    console.log(
      `[${testData.id}] Teams complete notify deferred (schedule retry queued; attempt=${testData.scheduleRetryAttempt || 0})`
    );
  } else {
    let hardTimer;
    try {
      await Promise.race([
        notifyTeamsTestComplete(testData, testData.id),
        new Promise((resolve) => {
          hardTimer = setTimeout(() => {
            console.warn(`[${testData.id}] Teams webhook notify: hard timeout 25s — continuing`);
            resolve({ ok: false, error: 'hard-timeout-25s' });
          }, 25000);
        }),
      ]);
    } catch (e) {
      console.warn(`[${testData.id}] Teams webhook notify: ${e.message}`);
    } finally {
      clearTimeout(hardTimer);
    }
  }
  try {
    await notifyBotJobsOnComplete(testData);
  } catch (e) {
    console.warn(`[${testData.id}] Bot callback notify: ${e.message}`);
  }
}

/** Test file paths passed to `playwright test` (excludes flags). */
function getPlaywrightTestPathArgs(args) {
  return args.filter(
    (arg) =>
      !arg.startsWith('-') &&
      (arg.endsWith('.spec.ts') || arg.endsWith('.test.ts') || arg.includes('/tests/'))
  );
}

/**
 * Mobile phase should not run when there are no mobile files, or when a desktop-only
 * grep (e.g. TC_FUNNEL_*) would match zero mobile tests — that yields "No tests found"
 * and overwrites the desktop HTML report with an empty report.
 */
function getMobileRunSkipReason(mobileArgs, selectedTestCases) {
  const paths = getPlaywrightTestPathArgs(mobileArgs);
  if (paths.length === 0) {
    return 'No mobile test files in run plan';
  }

  if (selectedTestCases && selectedTestCases.length > 0) {
    const { softIds, playwrightCases } = splitSoftOptionalTestCases(selectedTestCases);
    if (softIds.length > 0 && playwrightCases.length === 0) {
      return `Selected soft-fail optional case(s) are desktop INT-only: ${softIds.join(', ')}`;
    }
    const testIds = playwrightCases.map((tc) => {
      const match = tc.match(/^([^:]+)/);
      return match ? match[1].trim() : tc;
    });
    if (testIds.length === 0) {
      return 'No Playwright test cases selected for mobile phase';
    }
    const funnelOnly = testIds.every((id) => /FUNNEL/i.test(id));
    if (funnelOnly) {
      return `Selected test case(s) are desktop-only (no mobile equivalent): ${testIds.join(', ')}`;
    }
  }

  return null;
}

/** Soft-fail optional bundles for MyBiz INT Sanity (not Playwright test titles) */
const SOFT_INT_LISTING_ID = 'SOFT_INT_LISTING_STICKY_BAR';
const SOFT_INT_REVIEW_ID = 'SOFT_INT_REVIEW_TRAVELLER_FORM';
const SOFT_INT_BOOKING_ID_PREFIX_ID = 'SOFT_INT_BOOKING_ID_PREFIX';

function splitSoftOptionalTestCases(selectedTestCases) {
  const softIds = [];
  const playwrightCases = [];
  if (!selectedTestCases || selectedTestCases.length === 0) {
    return { softIds, playwrightCases, noneSelected: true };
  }
  for (const tc of selectedTestCases) {
    const idMatch = String(tc).match(/^([^:]+)/);
    const id = idMatch ? idMatch[1].trim() : String(tc).trim();
    if (
      id === SOFT_INT_LISTING_ID ||
      id === SOFT_INT_REVIEW_ID ||
      id === SOFT_INT_BOOKING_ID_PREFIX_ID
    ) {
      softIds.push(id);
    } else {
      playwrightCases.push(tc);
    }
  }
  return { softIds, playwrightCases, noneSelected: false };
}

function resolveIntSoftCheckFlags(selectedTestCases, includeListingChecks, includeReviewChecks) {
  const { softIds, noneSelected } = splitSoftOptionalTestCases(selectedTestCases);

  // No optional selection → full suite defaults (all ON)
  if (noneSelected) {
    const listingFromBody =
      includeListingChecks === undefined || includeListingChecks === null
        ? true
        : includeListingChecks === true ||
          includeListingChecks === 'true' ||
          includeListingChecks === 1 ||
          includeListingChecks === '1';
    const reviewFromBody =
      includeReviewChecks === undefined || includeReviewChecks === null
        ? true
        : includeReviewChecks === true ||
          includeReviewChecks === 'true' ||
          includeReviewChecks === 1 ||
          includeReviewChecks === '1';
    return {
      listingChecksOn: listingFromBody,
      reviewChecksOn: reviewFromBody,
      bookingIdPrefixCheckOn: true,
    };
  }

  // Soft options selected → enable only those bundles
  if (softIds.length > 0) {
    return {
      listingChecksOn: softIds.includes(SOFT_INT_LISTING_ID),
      reviewChecksOn: softIds.includes(SOFT_INT_REVIEW_ID),
      bookingIdPrefixCheckOn: softIds.includes(SOFT_INT_BOOKING_ID_PREFIX_ID),
    };
  }

  // Real Playwright cases only — INT soft defaults ON if INT suite runs
  return { listingChecksOn: true, reviewChecksOn: true, bookingIdPrefixCheckOn: true };
}

app.use(cors());
app.use(bodyParser.json());

// IMPORTANT: API routes must be defined BEFORE static middleware
// This ensures API routes are matched before Express tries to serve static files

// Store running test processes
const runningTests = new Map();

// Persist test runs history to file
const TEST_HISTORY_FILE = path.join(__dirname, '..', 'dashboard', 'test-history.json');

// Lock to prevent concurrent archiving and test execution
let archivingLock = false;
const archivingQueue = [];

// Load test history on startup (keep only last 15)
function loadTestHistory() {
  try {
    if (fs.existsSync(TEST_HISTORY_FILE)) {
      const history = JSON.parse(fs.readFileSync(TEST_HISTORY_FILE, 'utf-8'))
        .sort((a, b) => new Date(b.startTime) - new Date(a.startTime)) // Sort by newest first
        .slice(0, 15); // Keep only last 15
      
      history.forEach(test => {
        // Don't restore running tests, only completed ones
        if (test.status !== 'running') {
          runningTests.set(test.id, test);
        }
      });
      console.log(`Loaded ${history.length} test runs from history (limited to 15 most recent)`);
      
      // If we trimmed the history, save it back
      if (history.length < JSON.parse(fs.readFileSync(TEST_HISTORY_FILE, 'utf-8')).length) {
        fs.writeFileSync(TEST_HISTORY_FILE, JSON.stringify(history, null, 2));
      }
    }
  } catch (error) {
    console.error('Error loading test history:', error);
  }
}

// Save test history to file
// Keep last 15 in memory for performance, but preserve ALL tests with archived reports in file
function saveTestHistory() {
  try {
    // First, load existing history from file to preserve archived reports
    let existingHistory = [];
    if (fs.existsSync(TEST_HISTORY_FILE)) {
      try {
        existingHistory = JSON.parse(fs.readFileSync(TEST_HISTORY_FILE, 'utf-8'));
      } catch (error) {
        console.error('Error reading existing history:', error);
      }
    }
    
    // Get all current tests from runningTests map
    const currentTests = Array.from(runningTests.values());
    
    // Create a map of test IDs to tests for quick lookup
    const testMap = new Map();
    
    // First, add all existing tests from file (to preserve archived reports)
    existingHistory.forEach(test => {
      testMap.set(test.id, test);
    });
    
    // Then, update/add all current tests (this will update existing or add new)
    currentTests.forEach(test => {
      testMap.set(test.id, test);
    });
    
    // Convert back to array and sort by newest first
    const allHistory = Array.from(testMap.values())
      .sort((a, b) => new Date(b.startTime) - new Date(a.startTime));
    
    // Keep all tests with archived reports, plus last 15 without archived reports
    const testsWithArchived = allHistory.filter(test => test.htmlReportPath && test.htmlReportPath.includes('/archived/'));
    const testsWithoutArchived = allHistory.filter(test => !test.htmlReportPath || !test.htmlReportPath.includes('/archived/'));
    
    // Keep all archived tests, plus last 15 non-archived tests
    const historyToSave = [
      ...testsWithArchived, // Keep ALL archived reports
      ...testsWithoutArchived.slice(0, 15) // Keep last 15 non-archived
    ].sort((a, b) => new Date(b.startTime) - new Date(a.startTime));
    
    // Update runningTests map to only contain the last 15 for performance
    const historyForMemory = allHistory.slice(0, 15);
    runningTests.clear();
    historyForMemory.forEach(test => {
      runningTests.set(test.id, test);
    });
    
    // Save full history (with all archived reports) to file
    fs.writeFileSync(TEST_HISTORY_FILE, JSON.stringify(historyToSave, null, 2));
    console.log(`[SAVE_HISTORY] Saved ${historyToSave.length} tests to file (${testsWithArchived.length} with archived reports, ${testsWithoutArchived.slice(0, 15).length} recent without archived)`);
  } catch (error) {
    console.error('Error saving test history:', error);
  }
}

// Load history on startup
loadTestHistory();

// Environment configurations
const ENVIRONMENTS = {
  staging: {
    name: 'Staging',
    baseUrl: 'https://staging.quest2travel.org',
    apiBaseUrl: 'https://staging.quest2travel.org',
    defaultUsername: 'mmtsiddhant_employe',
    defaultPassword: 'Quest@2025',
    // Same lower orch as UAT (bookingId S2S)
    flightsOrchBaseUrl: 'http://10.212.122.174:8002',
  },
  uat: {
    name: 'UAT',
    baseUrl: 'https://corporate.quest2travel.org',
    apiBaseUrl: 'https://corporate-api.quest2travel.org',
    defaultUsername: 'mmtharshit',
    defaultPassword: 'P@55word',
    flightsOrchBaseUrl: 'http://10.212.122.174:8002',
  },
  production: {
    name: 'Production',
    baseUrl: 'https://corporate.quest2travel.in',
    apiBaseUrl: 'https://corporate-api.quest2travel.in',
    defaultUsername: 'mmtyatharth_mmt',
    defaultPassword: 'Hellog0##t#2',
    // Must override parent process.env (dashboard often inherits UAT orch IP)
    flightsOrchBaseUrl: 'http://b2b-flights-orchestrator.prd.mmt.internal',
  }
};

// Browser configurations
const BROWSERS = {
  chromium: { name: 'Chromium', icon: '🌐' },
  firefox: { name: 'Firefox', icon: '🦊' },
  webkit: { name: 'WebKit (Safari)', icon: '🧭' },
  'mobile-chrome': { name: 'Mobile Chrome', icon: '📱' },
  'mobile-safari': { name: 'Mobile Safari', icon: '📱' }
};

/**
 * Get Test Suites — curated MyBiz funnel catalog (see test-suite-discovery.js)
 */
function getTestSuites() {
  return discoverTestSuites();
}

// API Routes

// Get configurations
app.get('/api/config', (req, res) => {
  const TEST_SUITES = getTestSuites();
  const liveViewPort = parseInt(process.env.LIVE_VIEW_PORT || process.env.LIVE_VIEW_PORT_BASE || '6080', 10);
  const liveViewEnabled =
    process.env.LIVE_VIEW_ENABLED === undefined ||
    process.env.LIVE_VIEW_ENABLED === '' ||
    process.env.LIVE_VIEW_ENABLED === 'true' ||
    process.env.LIVE_VIEW_ENABLED === '1';
  const pool = poolInfo();

  res.json({
    environments: ENVIRONMENTS,
    browsers: BROWSERS,
    testSuites: TEST_SUITES,
    serviceGroups: getSuiteServiceGroups(),
    liveView: {
      enabled: liveViewEnabled,
      port: liveViewPort,
      path: '/vnc.html?autoconnect=true&resize=scale&reconnect=true',
      multiUser: true,
      poolSize: pool.poolSize,
      availableSlots: pool.available,
      portRange: `${pool.novncPortBase}-${pool.novncPortBase + pool.poolSize - 1}`,
      hint:
        `Multi-user: each headed run gets its own live stream (ports ${pool.novncPortBase}-${pool.novncPortBase + pool.poolSize - 1}) and its own report. ` +
        `Publish Docker ports e.g. -p ${pool.novncPortBase}-${pool.novncPortBase + pool.poolSize - 1}:${pool.novncPortBase}-${pool.novncPortBase + pool.poolSize - 1}. ` +
        `Open Live View from your running test status (not the shared lobby port).`,
    },
  });
});

// Get test status
app.get('/api/test/status/:testId', (req, res) => {
  const { testId } = req.params;
  const testData = runningTests.get(testId);
  
  if (!testData) {
    return res.json({ status: 'not_found' });
  }
  
  // Check if HTML report exists and test is still running - auto-complete
  // (Playwright may still be alive serving the HTML report; notify here so Teams is not blocked.)
  if (testData.status === 'running') {
    const htmlReportPath = path.join(__dirname, '..', 'playwright-report', 'index.html');
    if (fs.existsSync(htmlReportPath)) {
      const stats = fs.statSync(htmlReportPath);
      const reportTime = stats.mtime.getTime();
      const startTime = new Date(testData.startTime).getTime();
      // If report was modified after test started, mark as completed
      if (reportTime > startTime) {
        // Check output for completion indicators
        const outputText = (testData.output || []).join('');
        if (outputText.includes('Serving HTML report') || 
            outputText.includes('To open last HTML report') ||
            outputText.match(/\d+\s+(passed|failed|skipped)/)) {
          // Only finalize + Teams when the Playwright process has exited (exitCode set).
          // Otherwise exitCode===undefined marks 'failed' and can consume externalNotifySent early.
          if (testData.exitCode === undefined || testData.exitCode === null) {
            // report exists but process still closing — wait for on('close')
          } else {
            testData.status = testData.exitCode === 0 ? 'completed' : 'failed';
            if (!testData.endTime) {
              testData.endTime = new Date().toISOString();
              const startTime = new Date(testData.startTime);
              const endTime = new Date(testData.endTime);
              testData.duration = Math.round((endTime - startTime) / 1000);
            }
            saveTestHistory();
            void notifyExternalChannelsOnComplete(testData);
          }
        }
      }
    }
  }
  
  res.json({
    status: testData.status,
    displayName: testData.displayName,
    // Never ship full log buffer to UI — huge JSON freezes dashboard (blank right panel)
    output: Array.isArray(testData.output) ? testData.output.slice(-80) : [],
    error: testData.error,
    startTime: testData.startTime,
    endTime: testData.endTime,
    duration: testData.duration,
    progress: testData.progress,
    environment: testData.environment,
    browser: testData.browser,
    testSuite: testData.testSuite,
    liveView: testData.liveView || null,
    htmlReportPath: testData.htmlReportPath || null,
    reportDir: testData.reportDir || null,
    summary: testData.summary ? {
      workers: testData.summary.workers || [],
      testSuites: testData.summary.testSuites || [],
      httpStatusCodes: testData.summary.httpStatusCodes || [],
      retries: testData.summary.retries || 0,
      apiCalls: testData.summary.apiCalls || 0,
      errors: testData.summary.errors || 0
    } : null
  });
});

// Get test cases for a test suite
app.get('/api/test/cases/:suiteKey', (req, res) => {
  console.log(`[API] Route /api/test/cases/:suiteKey hit! Method: ${req.method}, Path: ${req.path}, Params:`, req.params);
  try {
    // Decode URL-encoded suite key
    let { suiteKey } = req.params;
    suiteKey = decodeURIComponent(suiteKey);
    console.log(`[API] Getting test cases for suite: ${suiteKey}`);
    
    // Handle 'all' suite - return empty (too many test cases)
    if (suiteKey === 'all' || !suiteKey) {
      console.log(`[API] 'all' suite selected - returning empty test cases`);
      return res.json({
        suiteKey: 'all',
        suiteName: 'All Tests',
        testCases: []
      });
    }
    
    const TEST_SUITES = discoverTestSuites();
    console.log(`[API] Available suites: ${Object.keys(TEST_SUITES).join(', ')}`);
    
    if (!TEST_SUITES[suiteKey]) {
      console.error(`[API] Test suite not found: ${suiteKey}`);
      console.error(`[API] Available suite keys: ${Object.keys(TEST_SUITES).join(', ')}`);
      return res.status(404).json({ 
        error: `Test suite not found: ${suiteKey}. Available: ${Object.keys(TEST_SUITES).join(', ')}`,
        testCases: []
      });
    }
    
    console.log(`[API] Suite config: ${JSON.stringify(TEST_SUITES[suiteKey])}`);
    let testCases = getTestCasesForSuite(suiteKey, TEST_SUITES);

    // MyBiz INT Sanity: E2E always runs with suite — Optional list = soft-fail check bundles only
    if (suiteKey === 'mybiz-int-funnel' || suiteKey === 'mybiz-int-funnel-rt') {
      testCases = [
        {
          name: 'Flight listing sticky bar checks (soft-fail)',
          fullName:
            'SOFT_INT_LISTING_STICKY_BAR: Flight listing sticky bar checks (soft-fail)',
        },
        {
          name: 'Review traveller form checks (soft-fail)',
          fullName:
            'SOFT_INT_REVIEW_TRAVELLER_FORM: Review traveller form checks (soft-fail)',
        },
        {
          name: 'Booking ID prefix QT/QM (soft-fail)',
          fullName: 'SOFT_INT_BOOKING_ID_PREFIX: Booking ID prefix QT/QM (soft-fail)',
        },
      ];
      console.log(`[API] INT suite — returning ${testCases.length} soft-fail optional cases (E2E hidden)`);
    }

    console.log(`[API] Found ${testCases.length} test cases for ${suiteKey}`);
    
    res.json({
      suiteKey,
      suiteName: TEST_SUITES[suiteKey].name,
      testCases: testCases
    });
  } catch (error) {
    console.error('[API] Error getting test cases:', error);
    console.error('[API] Error stack:', error.stack);
    res.status(500).json({ 
      error: 'Failed to get test cases: ' + error.message,
      testCases: []
    });
  }
});

// Run tests
app.post('/api/test/run', async (req, res) => {
  console.log('[API] POST /api/test/run received');
  console.log('[API] Request body:', JSON.stringify(req.body, null, 2));
  
  // Wait for any ongoing archiving to complete before starting new test
  // This prevents new tests from overwriting reports that are being archived
  while (archivingLock) {
    console.log('[API] Waiting for archiving to complete before starting new test...');
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  
  try {
    let {
      environment,
      browser,
      testSuite, // Optional: single test suite (backward compatibility)
      testSuites, // Optional: array of test suites to run
      testCase, // Optional: single test case (backward compatibility)
      testCases, // Optional: array of test cases to run
      customUsername,
      customPassword,
      workers,
      retries,
      headed,
      generateAllure,
      flowMode, // normal | guide | dynamic | capture
      includeListingChecks, // Master toggle for INT listing contract (default ON)
      includeReviewChecks, // Master toggle for INT review traveller contract (default ON)
      scheduled, // true when kicked by schedule-runner (enables fail-retry chain)
      scheduleRetry, // true when this run is a fail-retry in the chain
      scheduleRetryAttempt, // 0=initial, 1..3=retries
      playwrightTestTimeoutMs, // per-run Playwright test timeout (escalates on schedule retries)
      playwrightActionTimeoutMs,
      playwrightNavigationTimeoutMs,
      scheduleRetryOf, // prior test id this retry follows
    } = req.body;

    const normalizedFlowMode = String(flowMode || 'normal').toLowerCase();
    const isFlowDebug =
      normalizedFlowMode === 'guide' ||
      normalizedFlowMode === 'dynamic' ||
      normalizedFlowMode === 'capture';
    
    // Support both testCase (single) and testCases (array) for backward compatibility
    // If testCases is provided, use it; otherwise fall back to testCase
    const selectedTestCases = testCases && Array.isArray(testCases) && testCases.length > 0 
      ? testCases 
      : (testCase && testCase.trim() ? [testCase.trim()] : null);
    
    // Support both testSuite (single) and testSuites (array) for backward compatibility
    // If testSuites is provided, use it; otherwise fall back to testSuite or 'all'
    let selectedTestSuites = null;
    let isAllTestsSelected = false;
    
    if (testSuites && Array.isArray(testSuites) && testSuites.length > 0) {
      selectedTestSuites = testSuites;
      isAllTestsSelected = false; // Specific suites selected
    } else if (testSuite) {
      // Handle both string and array for testSuite (backward compatibility)
      if (Array.isArray(testSuite)) {
        selectedTestSuites = testSuite;
        isAllTestsSelected = false;
      } else if (testSuite === 'all') {
        selectedTestSuites = null; // null means all tests
        isAllTestsSelected = true;
      } else {
        selectedTestSuites = [testSuite];
        isAllTestsSelected = false;
      }
    } else {
      selectedTestSuites = null; // null means all tests
      isAllTestsSelected = true;
    }
    
    // Get dynamically discovered test suites FIRST (needed for mobile detection)
    const TEST_SUITES = discoverTestSuites();
    
    // Check if all test suites are selected (treat as "all tests")
    const totalSuites = Object.keys(TEST_SUITES).filter(key => key !== 'all').length;
    if (selectedTestSuites && selectedTestSuites.length > 0 && selectedTestSuites.length === totalSuites) {
      console.log(`[API] All test suites selected (${selectedTestSuites.length}/${totalSuites}), treating as "All Tests"`);
      selectedTestSuites = null; // null means all tests
      isAllTestsSelected = true;
      testSuite = 'all'; // Set testSuite to 'all' for project selection logic
    }
    
    // Validate selected test suites
    if (selectedTestSuites && selectedTestSuites.length > 0) {
      // Validate each suite exists
      for (const suite of selectedTestSuites) {
        if (!TEST_SUITES[suite]) {
          console.error(`[ERROR] Invalid test suite: ${suite}`);
          console.error(`[ERROR] Available test suites: ${Object.keys(TEST_SUITES).join(', ')}`);
          return res.status(400).json({ 
            error: `Invalid test suite: ${suite}. Available: ${Object.keys(TEST_SUITES).join(', ')}`,
            testId: null 
          });
        }
      }
      
      // Check if both desktop and mobile suites are selected
      const hasMobileSuite = selectedTestSuites.some(suite => {
        const suiteConfig = TEST_SUITES[suite];
        return suite.includes('-mobile') || 
               (suiteConfig && suiteConfig.path && suiteConfig.path.includes('.mobile.spec.ts'));
      });
      
      const hasDesktopSuite = selectedTestSuites.some(suite => {
        const suiteConfig = TEST_SUITES[suite];
        return !suite.includes('-mobile') && 
               suiteConfig && suiteConfig.path && !suiteConfig.path.includes('.mobile.spec.ts');
      });
      
      // Only auto-switch to mobile if ONLY mobile suites are selected (not when both desktop and mobile are selected)
      if (hasMobileSuite && !hasDesktopSuite && browser && !browser.includes('mobile')) {
        console.log(`[API] Only mobile test suites selected, setting browser to mobile-chrome`);
        browser = 'mobile-chrome';
      } else if (hasMobileSuite && hasDesktopSuite) {
        // Both desktop and mobile suites selected - filter based on browser type
        console.log(`[API] Both desktop and mobile suites selected - will filter suites based on browser: ${browser}`);
        // Filtering will happen later when building test paths
      }
    }
    
    console.log(`[API] Processing test run: suites=${selectedTestSuites ? selectedTestSuites.join(', ') : 'all'}, env=${environment}, browser=${browser}`);

    // Validate environment
    if (!ENVIRONMENTS[environment]) {
      return res.status(400).json({ 
        error: `Invalid environment: ${environment}`,
        testId: null 
      });
    }

    // Validate browser
    if (!BROWSERS[browser]) {
      return res.status(400).json({ 
        error: `Invalid browser: ${browser}`,
        testId: null 
      });
    }

    // Create meaningful test name
    let suiteName;
    if (selectedTestSuites && selectedTestSuites.length > 0) {
      if (selectedTestSuites.length === 1) {
        suiteName = TEST_SUITES[selectedTestSuites[0]]?.name || selectedTestSuites[0];
      } else {
        suiteName = `${selectedTestSuites.length} Selected Suites`;
      }
    } else {
      suiteName = 'All Tests';
    }
    const envName = ENVIRONMENTS[environment]?.name || environment;
    const browserName = BROWSERS[browser]?.name || browser;
    // Docker hosts are often UTC — force IST so dashboard/Teams titles match local time
    const timestamp = new Date().toLocaleString('en-GB', {
      timeZone: process.env.DISPLAY_TIMEZONE || 'Asia/Kolkata',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const testId = `${suiteName} - ${envName} - ${browserName} (${timestamp} IST)`;
    const testIdInternal = `test_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    // Default headed=true when client omits the field (dashboard checkbox defaults ON)
    // Guide / Dynamic / Capture always force headed + retries=0
    const headedResolved = isFlowDebug
      ? true
      : headed === undefined || headed === null
        ? true
        : headed;
    const runHeaded = isHeadedFlag(headedResolved);
    if (isFlowDebug) {
      retries = '0';
    }
    console.log(
      `[API] flowMode=${normalizedFlowMode} headed raw=${JSON.stringify(headed)} → resolved=${JSON.stringify(headedResolved)} → runHeaded=${runHeaded}`
    );

    // Isolated report + artifacts per concurrent user/run
    const reportDirRel = `playwright-report-runs/${testIdInternal}`;
    const outputDirRel = `test-results-runs/${testIdInternal}`;
    const reportDirAbs = path.join(__dirname, '..', reportDirRel);
    fs.mkdirSync(reportDirAbs, { recursive: true });
    fs.mkdirSync(path.join(__dirname, '..', outputDirRel), { recursive: true });

    let liveSession = null;
    if (runHeaded) {
      liveSession = await acquireLiveSession(testIdInternal);
      if (!liveSession && process.platform === 'linux') {
        return res.status(503).json({
          error:
            `No free headed live-view slots (max ${poolInfo().poolSize}). Wait for another user to finish or increase LIVE_VIEW_POOL_SIZE.`,
          testId: null,
          status: 'error',
        });
      }
    }

    // INT soft-fail optional cases (from Test Cases list) → env flags
    const { listingChecksOn, reviewChecksOn, bookingIdPrefixCheckOn } = resolveIntSoftCheckFlags(
      selectedTestCases,
      includeListingChecks,
      includeReviewChecks
    );

    const envCfg = ENVIRONMENTS[environment];
    const envVars = {
      ...process.env,
      ENV: environment,
      BASE_URL: envCfg.baseUrl,
      API_BASE_URL: envCfg.apiBaseUrl,
      TEST_USERNAME: customUsername || envCfg.defaultUsername,
      TEST_PASSWORD: customPassword || envCfg.defaultPassword,
      // Explicit per-env orch — do not keep parent UAT IP when ENV=production
      FLIGHTS_ORCH_BASE_URL: envCfg.flightsOrchBaseUrl,
      WORKERS: workers || '4',
      TEST_RETRIES: isFlowDebug ? '0' : retries || '1',
      REPORT_DIR: reportDirRel,
      PLAYWRIGHT_OUTPUT_DIR: outputDirRel,
      // Never leave `playwright test` hanging on "Serving HTML report at http://localhost:…" —
      // that blocks process close → Teams/bot notify never fires. Reports stay on disk; dashboard archives them.
      PLAYWRIGHT_HTML_OPEN: 'never',
      DISPLAY: liveSession ? liveSession.display : process.env.DISPLAY,
      INT_LISTING_CHECKS: listingChecksOn ? 'true' : 'false',
      INT_REVIEW_CHECKS: reviewChecksOn ? 'true' : 'false',
      INT_BOOKING_ID_PREFIX_CHECK: bookingIdPrefixCheckOn ? 'true' : 'false',
    };

    // Schedule retry timeout ladder (3→6→12→15 min). Manual runs keep default unless body sets it.
    {
      const rawTimeout = Number(playwrightTestTimeoutMs);
      if (Number.isFinite(rawTimeout) && rawTimeout > 0) {
        envVars.PLAYWRIGHT_TEST_TIMEOUT_MS = String(
          Math.min(Math.max(Math.floor(rawTimeout), 60_000), 15 * 60 * 1000)
        );
      }
      const rawAction = Number(playwrightActionTimeoutMs);
      if (Number.isFinite(rawAction) && rawAction > 0) {
        envVars.ACTION_TIMEOUT = String(Math.min(Math.max(Math.floor(rawAction), 1_000), 5 * 60 * 1000));
      }
      const rawNav = Number(playwrightNavigationTimeoutMs);
      if (Number.isFinite(rawNav) && rawNav > 0) {
        envVars.NAVIGATION_TIMEOUT = String(Math.min(Math.max(Math.floor(rawNav), 1_000), 8 * 60 * 1000));
      }
    }

    // Funnel guide / dynamic / capture (same flags as npm run test:funnel:uat:guide|dynamic / capture:*)
    if (normalizedFlowMode === 'guide') {
      envVars.STOP_AT_REVIEW_PAGE = 'true';
      envVars.PAUSE_ON_FAILURE = 'true';
      envVars.USE_AUTH_STATE = 'false';
    } else if (normalizedFlowMode === 'dynamic') {
      envVars.FUNNEL_DYNAMIC = 'true';
      envVars.PAUSE_ON_FAILURE = 'true';
      envVars.USE_AUTH_STATE = 'false';
    } else if (normalizedFlowMode === 'capture') {
      envVars.FUNNEL_CAPTURE = 'true';
      envVars.FLOW_CAPTURE = 'true';
      envVars.PAUSE_ON_FAILURE = 'true';
      envVars.USE_AUTH_STATE = 'false';
      envVars.FRESH_SESSION = 'true';
      const suiteHint = Array.isArray(selectedTestSuites)
        ? selectedTestSuites.join(' ')
        : String(testSuite || '');
      if (/hotel/i.test(suiteHint)) {
        envVars.CAPTURE_LABEL = 'hotel-dom';
        envVars.CAPTURE_STOP_AT = 'addServices';
      } else if (/int|funnel|mybiz/i.test(suiteHint)) {
        envVars.CAPTURE_LABEL = 'int-funnel';
        envVars.CAPTURE_STOP_AT = 'addServices';
      } else {
        envVars.CAPTURE_LABEL = 'flow';
        envVars.CAPTURE_STOP_AT = 'login';
      }
    }

    console.log(
      `[API] INT_LISTING_CHECKS=${envVars.INT_LISTING_CHECKS} INT_REVIEW_CHECKS=${envVars.INT_REVIEW_CHECKS} INT_BOOKING_ID_PREFIX_CHECK=${envVars.INT_BOOKING_ID_PREFIX_CHECK}`
    );
    if (isFlowDebug) {
      console.log(
        `[API] Flow debug ON mode=${normalizedFlowMode} STOP_AT_REVIEW=${envVars.STOP_AT_REVIEW_PAGE || ''} DYNAMIC=${envVars.FUNNEL_DYNAMIC || ''} CAPTURE=${envVars.FUNNEL_CAPTURE || ''} label=${envVars.CAPTURE_LABEL || ''}`
      );
    }
    if (runHeaded && !envVars.DISPLAY) {
      envVars.DISPLAY = ':99';
    }
    
    // TEST_SUITES already declared at line 226, no need to redeclare
    
    let command = 'npx';
    let args = ['playwright', 'test'];
    
    // Add test paths based on selected suites
    if (selectedTestSuites && selectedTestSuites.length > 0) {
      // Multiple or single suite selected
      const allPaths = [];
      
      // Filter suites based on browser type if both desktop and mobile suites are selected
      const filteredSuites = selectedTestSuites.filter(suiteKey => {
        const suiteConfig = TEST_SUITES[suiteKey];
        if (!suiteConfig || !suiteConfig.path) return false;
        
        const isMobileSuite = suiteKey.includes('-mobile') || 
                             suiteConfig.path.includes('.mobile.spec.ts');
        const isDesktopSuite = !isMobileSuite;
        
        // If browser is mobile, only include mobile suites
        if (browser && browser.includes('mobile')) {
          return isMobileSuite;
        }
        // If browser is desktop, only include desktop suites
        else {
          return isDesktopSuite;
        }
      });
      
      if (filteredSuites.length === 0) {
        console.warn(`[${testId}] No suites match browser type ${browser} after filtering. Selected: ${selectedTestSuites.join(', ')}`);
      }
      
      filteredSuites.forEach(suiteKey => {
        const suiteConfig = TEST_SUITES[suiteKey];
        if (!suiteConfig || !suiteConfig.path) {
          console.warn(`[${testId}] Test suite configuration missing path: ${suiteKey}`);
          return;
        }
        // Split space-separated paths into separate arguments
        const paths = suiteConfig.path.split(' ');
        paths.forEach(path => {
          if (path.trim()) {
            allPaths.push(path.trim());
          }
        });
      });
      
      // Add all paths to args
      allPaths.forEach(path => {
        args.push(path);
      });
      
      console.log(`[${testId}] Running ${filteredSuites.length} test suite(s) for ${browser}: ${filteredSuites.join(', ')}`);
      console.log(`[${testId}] Test paths: ${allPaths.join(', ')}`);
    } else {
      // For "All Tests", run in specific order:
      // Desktop: Login API → Login UI → Dashboard → Requisition
      // Mobile: Login API → Login UI → Dashboard → Requisition
      
      // Separate desktop and mobile suites
      const desktopSuites = [];
      const mobileSuites = [];
      
      Object.entries(TEST_SUITES).forEach(([key, suite]) => {
        if (key === 'all' || !suite.path) return; // Skip 'all' itself and suites without paths
        
        // Check if it's a mobile suite
        const isMobileSuite = key.includes('-mobile') || suite.path.includes('.mobile.spec.ts');
        
        if (isMobileSuite) {
          mobileSuites.push({ key, suite });
        } else {
          // Only add to desktop if it's NOT a mobile suite
          desktopSuites.push({ key, suite });
        }
      });
      
      // Order function: Login API → Login UI → Dashboard → Requisition → Others
      const getOrder = (key) => {
        if (key.includes('login') && key.includes('api')) return 1; // Login API first
        if (key.includes('login') && key.includes('ui')) return 2; // Login UI second
        if (key.includes('dashboard') || key.includes('home')) return 3; // Dashboard third
        if (key.includes('requisition')) return 4; // Requisition fourth
        return 5; // All others last
      };
      
      // Sort desktop suites by order, then alphabetically within same order
      desktopSuites.sort((a, b) => {
        const orderA = getOrder(a.key);
        const orderB = getOrder(b.key);
        if (orderA !== orderB) return orderA - orderB;
        return a.key.localeCompare(b.key);
      });
      
      // Sort mobile suites by order, then alphabetically within same order
      mobileSuites.sort((a, b) => {
        const orderA = getOrder(a.key);
        const orderB = getOrder(b.key);
        if (orderA !== orderB) return orderA - orderB;
        return a.key.localeCompare(b.key);
      });
      
      // Build paths in order
      const allPaths = [];
      
      // Add desktop paths first
      desktopSuites.forEach(({ suite }) => {
        const paths = suite.path.split(' ').filter(p => p.trim());
        paths.forEach(path => {
          if (path.trim()) {
            allPaths.push(path.trim());
          }
        });
      });
      
      // Add mobile paths (will be filtered later based on browser)
      // Mobile paths are added here but will be handled separately in mobile test execution
      
      allPaths.forEach(path => {
        if (path && path.trim()) {
          args.push(path.trim());
        }
      });
      
      console.log(`[${testId}] Running All Tests in order (Desktop):`);
      desktopSuites.forEach(({ key, suite }, index) => {
        console.log(`[${testId}]   ${index + 1}. ${key}: ${suite.path}`);
      });
      
      if (mobileSuites.length > 0) {
        console.log(`[${testId}] Mobile tests will run after desktop (${mobileSuites.length} suites):`);
        mobileSuites.forEach(({ key, suite }, index) => {
          console.log(`[${testId}]   ${index + 1}. ${key}: ${suite.path}`);
        });
      }
    }
  
    // Add test case filter if specific Playwright test case(s) are selected
    // Soft-fail optional IDs (SOFT_INT_*) are env flags only — never --grep
    const { playwrightCases } = splitSoftOptionalTestCases(selectedTestCases);
    if (playwrightCases.length > 0) {
      const testIds = playwrightCases.map(tc => {
        const match = tc.match(/^([^:]+)/);
        return match ? match[1].trim() : tc;
      });
      
      if (testIds.length === 1) {
        const escapedTestCase = testIds[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        args.push('--grep', escapedTestCase);
        console.log(`[${testId}] Running specific test case: ${playwrightCases[0]} (ID: ${testIds[0]})`);
      } else {
        const grepPattern = `(${testIds.join('|')})`;
        args.push('--grep', grepPattern);
        console.log(`[${testId}] Running ${playwrightCases.length} specific test cases: ${testIds.join(', ')}`);
        console.log(`[${testId}] Grep pattern: ${grepPattern}`);
      }
    } else if (selectedTestCases && selectedTestCases.length > 0) {
      console.log(
        `[${testId}] Soft-fail optional case(s) only — running full INT suite with INT_*_CHECKS env (no --grep)`
      );
    }

  // Capture mode always runs flow-capture.manual.spec (suite checkboxes only hint CAPTURE_LABEL)
  if (normalizedFlowMode === 'capture') {
    const captureSpec = 'tests/ui/funnel/flow-capture.manual.spec.ts';
    const filtered = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '--grep') {
        i += 1;
        continue;
      }
      if (
        typeof a === 'string' &&
        (a.endsWith('.spec.ts') || a.endsWith('.test.ts') || a.includes('/tests/'))
      ) {
        continue;
      }
      filtered.push(a);
    }
    const testIdx = filtered.indexOf('test');
    if (testIdx >= 0) filtered.splice(testIdx + 1, 0, captureSpec);
    else filtered.push(captureSpec);
    args.length = 0;
    args.push(...filtered);
    console.log(
      `[${testId}] Capture mode → ${captureSpec} (label=${envVars.CAPTURE_LABEL} stopAt=${envVars.CAPTURE_STOP_AT})`
    );
  }
  
  // Add browser project
  // For "All Tests", run desktop tests in selected browser + mobile tests in corresponding mobile browser
  // IMPORTANT: Both projects run in the SAME Playwright execution, but with workers=1 they run sequentially
  // However, to avoid session conflicts, we'll run desktop first, then mobile in a follow-up
  // For specific test suites, use the selected browser project
  if (testSuite === 'all') {
    // Map desktop browser to corresponding mobile browser
    const mobileBrowserMap = {
      'chromium': 'mobile-chrome',
      'firefox': 'mobile-chrome',  // Firefox uses mobile-chrome for mobile
      'webkit': 'mobile-safari',
      'mobile-chrome': 'mobile-chrome',  // If mobile selected, use same
      'mobile-safari': 'mobile-safari'
    };
    
    const mobileBrowser = mobileBrowserMap[browser] || 'mobile-chrome';
    
    // Run both desktop and mobile projects
    // With workers=1, tests run sequentially, but projects might still run in parallel
    // To ensure no session conflicts, we'll run desktop first, then mobile
    // For now, run desktop only - we'll handle mobile separately after desktop completes
    args.push('--project', browser);
    console.log(`[${testId}] Running All Tests - Desktop: ${browser} (will run mobile: ${mobileBrowser} after desktop completes)`);
    
    // Store mobile browser for sequential execution
    envVars.MOBILE_BROWSER = mobileBrowser;
    envVars.RUN_MOBILE_AFTER = 'true';
  } else {
    // For specific test suites, use the selected browser project
    // Simple project selection - just use the browser name
    // Note: When a specific file path is provided, Playwright still applies project filters
    // The project's testIgnore patterns should not affect the specified file, but we log it for debugging
    args.push('--project', browser);
    console.log(`[${testId}] Using project: ${browser} for suite: ${testSuite}`);
  }
  
  // Clean Allure results BEFORE test starts (if generating Allure report)
  if (generateAllure) {
    const allureResultsDir = path.join(__dirname, '..', 'allure-results');
    if (fs.existsSync(allureResultsDir)) {
      try {
        const files = fs.readdirSync(allureResultsDir);
        files.forEach(file => {
          const filePath = path.join(allureResultsDir, file);
          try {
            if (fs.statSync(filePath).isFile()) {
              fs.unlinkSync(filePath);
            }
          } catch (e) {
            // Ignore errors
          }
        });
        console.log(`[${testId}] Cleaned old Allure results before test start`);
      } catch (error) {
        console.error(`[${testId}] Error cleaning Allure results:`, error);
      }
    }
  }
  
  // Do NOT pass CLI `--reporter` — it overrides playwright.config and drops REPORT_DIR
  // outputFolder (all runs land in shared playwright-report/ and overwrite prior videos).
  // Config reads REPORT_DIR / PLAYWRIGHT_OUTPUT_DIR / GENERATE_ALLURE from env instead.
  envVars.GENERATE_ALLURE =
    generateAllure === false || generateAllure === 'false' || generateAllure === 0 || generateAllure === '0'
      ? 'false'
      : 'true';
  console.log(
    `[${testId}] Reporters via config — REPORT_DIR=${envVars.REPORT_DIR} OUTPUT=${envVars.PLAYWRIGHT_OUTPUT_DIR} ALLURE=${envVars.GENERATE_ALLURE}`
  );
  
  // Add other options
  if (runHeaded) {
    args.push('--headed');
    envVars.HEADED = 'true';
    console.log(`[${testId}] Playwright --headed enabled (DISPLAY=${envVars.DISPLAY || process.env.DISPLAY || 'unset'})`);
  } else {
    console.log(`[${testId}] Playwright headless (checkbox off)`);
  }
  
  // Force workers=1 for ALL test suites (no parallel execution)
  // This ensures all tests run sequentially, one after another
  // Tests are independent (no test.describe.serial()) so failures don't skip others
  envVars.WORKERS = '1';
  args.push('--workers', '1');
  console.log(`[${testId}] Forcing workers=1 for all test suites (sequential execution, no parallel)`);
  
  if (retries) {
    args.push('--retries', retries.toString());
  }

  // Use local playwright binary instead of npx to avoid permission issues
  // This avoids EPERM errors when npx tries to access global npm modules
  // The binary is a symlink to @playwright/test/cli.js with a shebang
  const localPlaywright = path.join(__dirname, '..', 'node_modules', '.bin', 'playwright');
  let finalCommand = command;
  let finalArgs = args;
  
  if (fs.existsSync(localPlaywright)) {
    // Execute directly - the shebang (#!/usr/bin/env node) will be respected
    // This is more idiomatic than using 'node' explicitly and works cross-platform
    // with shell: true in spawn options
    finalCommand = localPlaywright;
    finalArgs = args.slice(1); // Remove 'playwright' from args since we're calling it directly
    console.log(`[${testId}] Using local Playwright binary: ${localPlaywright}`);
  } else {
    // Fallback to npx (may have permission issues)
    console.log(`[${testId}] Local Playwright not found, using npx (may have permission issues)`);
  }

  // Linux/Docker headed → per-run DISPLAY (isolated live stream)
  ({ command: finalCommand, args: finalArgs } = resolveHeadedLaunch(
    finalCommand,
    finalArgs,
    runHeaded,
    testId,
    liveSession ? liveSession.display : null
  ));
  
  // Log the final command for debugging
  console.log(`[${testId}] Executing: ${finalCommand || command} ${finalArgs ? finalArgs.join(' ') : args.join(' ')}`);
  
  // Start test process
  // Use shell: false to prevent shell from interpreting special characters in arguments (like parentheses in grep patterns)
  const testProcess = spawn(finalCommand, finalArgs, {
    cwd: path.join(__dirname, '..'),
    env: envVars,
    shell: false, // Changed to false to avoid shell interpretation of special chars in grep patterns
    detached: false // Keep attached so we can kill it properly
  });
  
  console.log(`[${testId}] Started test process with PID: ${testProcess.pid}`);

  const testData = {
    id: testIdInternal, // Internal ID for tracking
    displayName: testId, // User-friendly display name
    status: 'running',
    startTime: new Date().toISOString(),
    environment,
    browser,
    testSuite,
    testSuites: selectedTestSuites,
    suiteName,
    envName,
    browserName,
    scheduled: scheduled === true || scheduled === 'true' || scheduled === 1 || scheduled === '1',
    scheduleRetry:
      scheduleRetry === true ||
      scheduleRetry === 'true' ||
      scheduleRetry === 1 ||
      scheduleRetry === '1',
    scheduleRetryAttempt: Number(scheduleRetryAttempt) || 0,
    playwrightTestTimeoutMs: (() => {
      const n = Number(playwrightTestTimeoutMs);
      return Number.isFinite(n) && n > 0 ? Math.min(Math.max(Math.floor(n), 60_000), 15 * 60 * 1000) : undefined;
    })(),
    playwrightActionTimeoutMs: envVars.ACTION_TIMEOUT ? Number(envVars.ACTION_TIMEOUT) : undefined,
    playwrightNavigationTimeoutMs: envVars.NAVIGATION_TIMEOUT ? Number(envVars.NAVIGATION_TIMEOUT) : undefined,
    scheduleRetryOf: scheduleRetryOf || null,
    reportDir: reportDirRel,
    outputDir: outputDirRel,
    liveView: liveSession
      ? {
          enabled: true,
          port: liveSession.novncPort,
          path: liveSession.liveViewPath,
          display: liveSession.display,
          slotIndex: liveSession.slotIndex,
        }
      : null,
    output: [],
    error: [],
    process: testProcess,
    progress: {
      total: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      running: 0,
      currentWorker: 0,
      totalWorkers: workers || 4
    },
    summary: {
      workers: [],
      testSuites: [],
      httpStatusCodes: [],
      retries: 0,
      apiCalls: 0,
      errors: 0
    }
  };

  runningTests.set(testIdInternal, testData);
  saveTestHistory(); // Persist immediately
  void notifyExternalChannelsOnStart(testData);

  // Create log file for this test run
  const logDir = path.join(__dirname, '..', 'logs', 'test-runs');
  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }
  // Create meaningful log file name (use display name, not internal ID)
  // Include milliseconds to ensure uniqueness even if tests start in the same second
  const logTimestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -1); // Keep milliseconds for uniqueness
  // Use the meaningful display name, not the internal testId
  const safeDisplayName = testId.replace(/[^a-zA-Z0-9\s]/g, '_').replace(/\s+/g, '_').substring(0, 60);
  // Include internal ID suffix to ensure absolute uniqueness
  const logFileName = `${safeDisplayName}-${logTimestamp}-${testIdInternal.slice(-8)}.log`;
  const logFilePath = path.join(logDir, logFileName);
  const logStream = fs.createWriteStream(logFilePath, { flags: 'a' });
  testData.logFile = logFilePath;
  testData.logFileName = logFileName;
  
  // Capture output and parse progress with enhanced logging
  testProcess.stdout.on('data', (data) => {
    const rawOutput = data.toString();
    const lines = rawOutput.split('\n').filter(line => line.trim());
    
    lines.forEach(line => {
      // Parse and format the log line
      const formattedLine = parseLogLine(line, testData);
      
      // Store both raw and formatted output
      testData.output.push(formattedLine);
      
      // Write formatted line to log file
      logStream.write(`${formattedLine}\n`);
      
      // Keep only last 1000 lines
      if (testData.output.length > 1000) {
        testData.output.shift();
      }
      
      // Update progress with enhanced parsing
      testData.progress = parseTestProgress(line, testData.progress);
      
      // Extract summary information
      const summary = extractLogSummary([line], testData);
      // Merge workers (avoid duplicates)
      summary.workers.forEach(w => {
        if (!testData.summary.workers.includes(w)) {
          testData.summary.workers.push(w);
        }
      });
      // Merge test suites (avoid duplicates)
      summary.testSuites.forEach(s => {
        if (!testData.summary.testSuites.includes(s)) {
          testData.summary.testSuites.push(s);
        }
      });
      // Merge HTTP status codes
      if (summary.httpStatusCodes.length > 0) {
        testData.summary.httpStatusCodes.push(...summary.httpStatusCodes);
      }
      testData.summary.retries += summary.retries;
      testData.summary.apiCalls += summary.apiCalls;
      testData.summary.errors += summary.errors;
    });
  });

  testProcess.stderr.on('data', (data) => {
    const rawError = data.toString();
    const timestamp = new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const formattedError = `[${timestamp}] ❌ [STDERR] ${rawError.trim()}`;
    
    testData.error.push(formattedError);
    // Write formatted error to log file
    logStream.write(`${formattedError}\n`);
    // Keep only last 1000 lines
    if (testData.error.length > 1000) {
      testData.error.shift();
    }
    
    // Update error count in summary
    testData.summary.errors++;
  });

  testProcess.on('close', async (code) => {
    // Close log stream
    if (logStream) {
      logStream.end();
      console.log(`[${testIdInternal}] Logs saved to: ${logFilePath}`);
    }

    // Free this user's headed live-view slot (DISPLAY + noVNC port)
    try {
      releaseLiveSession(testIdInternal);
    } catch (e) {
      console.warn(`[${testIdInternal}] releaseLiveSession: ${e.message}`);
    }
    
    testData.status = code === 0 ? 'completed' : 'failed';
    testData.endTime = new Date().toISOString();
    testData.exitCode = code;
    testData.process = null; // Remove process reference
    
    // Calculate duration
    const startTime = new Date(testData.startTime);
    const endTime = new Date(testData.endTime);
    testData.duration = Math.round((endTime - startTime) / 1000); // Duration in seconds
    
    // Archive THIS run's isolated report (not shared playwright-report/)
    const runReportIndex = path.join(__dirname, '..', reportDirRel, 'index.html');
    const legacyReportIndex = path.join(__dirname, '..', 'playwright-report', 'index.html');
    const htmlReportPath = fs.existsSync(runReportIndex) ? runReportIndex : legacyReportIndex;
    if (fs.existsSync(htmlReportPath)) {
      await new Promise(resolve => setTimeout(resolve, 2000));
      if (fs.existsSync(htmlReportPath)) {
        console.log(`[${testIdInternal}] Archiving per-run report from ${htmlReportPath}`);
        await archiveTestReportWithLock(testIdInternal, testData);
      }
    } else {
      console.warn(`[${testIdInternal}] HTML report not found at ${runReportIndex}`);
    }
    
    saveTestHistory(); // Persist after completion
    
    console.log(`[${testIdInternal}] Test process closed with code ${code}`);
    
    // Run mobile tests if:
    // 1. "All Tests" was selected (runs after desktop completes)
    // 2. OR a mobile test suite was selected (runs after desktop completes)
    const hasMobileSuite = selectedTestSuites && selectedTestSuites.length > 0 
      ? selectedTestSuites.some(suite => {
          const suiteConfig = TEST_SUITES[suite];
          return suite.includes('-mobile') || 
                 (suiteConfig && suiteConfig.path && suiteConfig.path.includes('.mobile.spec.ts'));
        })
      : false;
    
    const shouldRunMobile = (isAllTestsSelected || hasMobileSuite) && 
                           envVars.RUN_MOBILE_AFTER === 'true' && 
                           envVars.MOBILE_BROWSER;
    
    if (!shouldRunMobile) {
      console.log(`[${testIdInternal}] Skipping mobile tests`);
      console.log(`[${testIdInternal}] Selected suites: ${selectedTestSuites ? selectedTestSuites.join(', ') : 'all'}`);
      console.log(`[${testIdInternal}] isAllTestsSelected: ${isAllTestsSelected}, hasMobileSuite: ${hasMobileSuite}`);
      await notifyExternalChannelsOnComplete(testData);
    } else {
      const reason = isAllTestsSelected ? 'All Tests selected' : 'Mobile suite selected';
      console.log(`[${testIdInternal}] ${reason} - will run mobile tests sequentially after desktop completes`);
      const mobileBrowser = envVars.MOBILE_BROWSER;
      console.log(`[${testIdInternal}] Desktop tests completed, now running mobile tests in ${mobileBrowser}...`);
      
      // Create a new test run for mobile tests
      const mobileTestId = `${suiteName} - ${envName} - ${mobileBrowser} (Mobile) (${timestamp})`;
      const mobileTestIdInternal = `test_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      
      // Build mobile test command (same as desktop but with mobile project)
      const mobileArgs = ['playwright', 'test'];
      
      // Add same test paths as desktop, but only mobile suites
      if (isAllTestsSelected) {
        // For "All Tests", run mobile test suites in specific order:
        // Mobile: Login API → Login UI → Dashboard → Requisition
        const mobileTestSuites = [];
        
        Object.entries(TEST_SUITES).forEach(([key, suite]) => {
          if (key === 'all' || !suite.path) return;
          // Only include mobile suites
          if (key.includes('-mobile') || suite.path.includes('.mobile.spec.ts')) {
            mobileTestSuites.push({ key, suite });
          }
        });
        
        // Order function: Login API → Login UI → Dashboard → Requisition → Others
        const getOrder = (key) => {
          if (key.includes('login') && key.includes('api')) return 1; // Login API first
          if (key.includes('login') && key.includes('ui')) return 2; // Login UI second
          if (key.includes('dashboard') || key.includes('home')) return 3; // Dashboard third
          if (key.includes('requisition')) return 4; // Requisition fourth
          return 5; // All others last
        };
        
        // Sort mobile suites by order, then alphabetically within same order
        mobileTestSuites.sort((a, b) => {
          const orderA = getOrder(a.key);
          const orderB = getOrder(b.key);
          if (orderA !== orderB) return orderA - orderB;
          return a.key.localeCompare(b.key);
        });
        
        // Add paths in order
        mobileTestSuites.forEach(({ suite }) => {
          const paths = suite.path.split(' ').filter(p => p.trim());
          paths.forEach(path => {
            if (path.trim()) {
              mobileArgs.push(path.trim());
            }
          });
        });
        
        console.log(`[${mobileTestIdInternal}] Running Mobile Tests in order:`);
        mobileTestSuites.forEach(({ key, suite }, index) => {
          console.log(`[${mobileTestIdInternal}]   ${index + 1}. ${key}: ${suite.path}`);
        });
      } else if (selectedTestSuites && selectedTestSuites.length > 0) {
        // Filter to only mobile suites for mobile execution
        const mobileFilteredSuites = selectedTestSuites.filter(suiteKey => {
          const suiteConfig = TEST_SUITES[suiteKey];
          if (!suiteConfig || !suiteConfig.path) return false;
          return suiteKey.includes('-mobile') || suiteConfig.path.includes('.mobile.spec.ts');
        });
        
        // Add paths for mobile-filtered suites only
        mobileFilteredSuites.forEach(suiteKey => {
          const suiteConfig = TEST_SUITES[suiteKey];
          if (suiteConfig && suiteConfig.path) {
            const paths = suiteConfig.path.split(' ');
            paths.forEach(path => {
              if (path.trim()) {
                mobileArgs.push(path.trim());
              }
            });
          }
        });
        
        console.log(`[${mobileTestIdInternal}] Mobile test suites: ${mobileFilteredSuites.join(', ')} (filtered from ${selectedTestSuites.length} selected)`);
      }
      
      // Add mobile project only
      mobileArgs.push('--project', mobileBrowser);
      
      // Add same options as desktop
      // Add test case filter for mobile tests if specific test case(s) are selected
      if (selectedTestCases && selectedTestCases.length > 0) {
        const { playwrightCases } = splitSoftOptionalTestCases(selectedTestCases);
        if (playwrightCases.length > 0) {
          const testIds = playwrightCases.map(tc => {
            const match = tc.match(/^([^:]+)/);
            return match ? match[1].trim() : tc;
          });
          
          if (testIds.length === 1) {
            const escapedTestCase = testIds[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            mobileArgs.push('--grep', escapedTestCase);
          } else {
            const grepPattern = `(${testIds.join('|')})`;
            mobileArgs.push('--grep', grepPattern);
          }
        }
      }
      
      // Same as desktop: no CLI --reporter (keep per-run REPORT_DIR for HTML+video)
      
      if (runHeaded) {
        mobileArgs.push('--headed');
      }
      
      mobileArgs.push('--workers', '1');
      
      if (retries) {
        mobileArgs.push('--retries', retries.toString());
      }

      const mobileSkipReason = getMobileRunSkipReason(mobileArgs, selectedTestCases);
      if (mobileSkipReason) {
        console.log(`[${testIdInternal}] Skipping mobile tests: ${mobileSkipReason}`);
        testData.mobileStatus = 'skipped';
        testData.mobileSkipReason = mobileSkipReason;
        saveTestHistory();
        // Funnel "all" sets RUN_MOBILE_AFTER but curated suites have no mobile specs —
        // still post Teams complete (previously only notified on mobile process close).
        await notifyExternalChannelsOnComplete(testData);
      } else {
      // Mobile report: per-run dir (never shared playwright-report-mobile overwrite)
      const mobileReportRel = `playwright-report-runs/${testIdInternal}-mobile`;
      fs.mkdirSync(path.join(__dirname, '..', mobileReportRel), { recursive: true });
      const mobileEnvVars = { ...envVars, REPORT_DIR: mobileReportRel };
      
      // Execute mobile tests
      let mobileFinalCommand = finalCommand || command;
      let mobileFinalArgs = mobileFinalCommand === localPlaywright ? mobileArgs.slice(1) : mobileArgs;
      // Rebuild headed launch from playwright binary (don't nest xvfb twice)
      if (runHeaded) {
        const baseCmd = fs.existsSync(localPlaywright) ? localPlaywright : (command === 'npx' ? 'npx' : command);
        const baseArgs = fs.existsSync(localPlaywright) ? mobileArgs.slice(1) : mobileArgs;
        ({ command: mobileFinalCommand, args: mobileFinalArgs } = resolveHeadedLaunch(
          baseCmd,
          baseArgs,
          runHeaded,
          mobileTestIdInternal
        ));
      } else if (fs.existsSync(localPlaywright)) {
        mobileFinalCommand = localPlaywright;
        mobileFinalArgs = mobileArgs.slice(1);
      }
      
      console.log(`[${mobileTestIdInternal}] Starting mobile tests: ${mobileFinalCommand} ${mobileFinalArgs.join(' ')}`);
      
      // Use shell: false to prevent shell from interpreting special characters in arguments
      const mobileTestProcess = spawn(mobileFinalCommand, mobileFinalArgs, {
        cwd: path.join(__dirname, '..'),
        env: mobileEnvVars,
        shell: false, // Changed to false to avoid shell interpretation of special chars in grep patterns
        detached: false
      });
      
      // Create mobile test data (merge with desktop results)
      testData.mobileTestId = mobileTestIdInternal;
      testData.mobileStatus = 'running';
      testData.mobileStartTime = new Date().toISOString();
      
      // Handle mobile test completion
      mobileTestProcess.on('close', async (mobileCode) => {
        testData.mobileStatus = mobileCode === 0 ? 'completed' : 'failed';
        testData.mobileEndTime = new Date().toISOString();
        testData.mobileExitCode = mobileCode;
        
        const mobileStartTime = new Date(testData.mobileStartTime);
        const mobileEndTime = new Date(testData.mobileEndTime);
        testData.mobileDuration = Math.round((mobileEndTime - mobileStartTime) / 1000);
        
        // Update overall status (failed if either desktop or mobile failed; skipped mobile is OK)
        if (testData.status === 'failed' || testData.mobileStatus === 'failed') {
          testData.status = 'failed';
        }
        
        saveTestHistory();
        console.log(`[${mobileTestIdInternal}] Mobile tests completed with code ${mobileCode}`);
        await notifyExternalChannelsOnComplete(testData);
      });
      
      // Capture mobile test output (merge with desktop)
      mobileTestProcess.stdout.on('data', (data) => {
        const rawOutput = data.toString();
        const lines = rawOutput.split('\n').filter(line => line.trim());
        lines.forEach(line => {
          const formattedLine = parseLogLine(line, testData);
          testData.output.push(`[MOBILE] ${formattedLine}`);
          logStream.write(`[MOBILE] ${formattedLine}\n`);
          testData.progress = parseTestProgress(line, testData.progress);
        });
      });
      
      mobileTestProcess.stderr.on('data', (data) => {
        const rawError = data.toString();
        const timestamp = new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
        const formattedError = `[${timestamp}] ❌ [MOBILE STDERR] ${rawError.trim()}`;
        testData.error.push(formattedError);
        logStream.write(`${formattedError}\n`);
      });
      }
    }
    
    // HTML report is automatically generated by Playwright with --reporter html
    // Note: Archiving now happens immediately in testProcess.on('close') to prevent overwrites
    // This setTimeout is just for status updates if the test is still running
    setTimeout(() => {
      const htmlReportPath = path.join(__dirname, '..', 'playwright-report', 'index.html');
      if (fs.existsSync(htmlReportPath)) {
        const stats = fs.statSync(htmlReportPath);
        console.log(`[${testIdInternal}] HTML report available at playwright-report/index.html (updated: ${stats.mtime})`);
        
        // Mark as completed when report is ready (archiving already done in on('close'))
        if (testData.status === 'running') {
          testData.status = code === 0 ? 'completed' : 'failed';
          saveTestHistory();
        }
      } else {
        console.warn(`[${testIdInternal}] HTML report not found at ${htmlReportPath}`);
      }
    }, 2000); // Increased timeout to ensure report is written
    
    // Generate Allure report if requested (even if tests fail)
    if (generateAllure) {
      // Wait for allure-results to be written (Playwright writes them during test execution)
      setTimeout(() => {
        const allureResultsDir = path.join(__dirname, '..', 'allure-results');
        const resultsFiles = fs.existsSync(allureResultsDir) 
          ? fs.readdirSync(allureResultsDir).filter(f => f.endsWith('.json') || f.endsWith('.txt'))
          : [];
        
        if (resultsFiles.length === 0) {
          console.warn(`[${testId}] No Allure results found. Tests may not have written results.`);
          return;
        }
        
        console.log(`[${testId}] Found ${resultsFiles.length} Allure result files, generating report...`);
        
        const allureProcess = spawn('npm', ['run', 'allure:generate'], {
          cwd: path.join(__dirname, '..'),
          shell: true,
          stdio: 'pipe'
        });
        
        let allureOutput = '';
        allureProcess.stdout.on('data', (data) => {
          allureOutput += data.toString();
        });
        
        allureProcess.stderr.on('data', (data) => {
          allureOutput += data.toString();
        });
        
        allureProcess.on('close', (allureCode) => {
          if (allureCode === 0) {
            console.log(`[${testId}] ✅ Allure report generated successfully`);
          } else {
            console.error(`[${testId}] ❌ Allure report generation failed with code ${allureCode}`);
            console.error(`[${testId}] Allure output: ${allureOutput}`);
          }
        });
        
        allureProcess.on('error', (error) => {
          console.error(`[${testId}] Error generating Allure report:`, error);
        });
      }, 3000); // Wait 3 seconds for file system to sync
    }
  });
  
  testProcess.on('error', (error) => {
    console.error(`[${testId}] Test process error:`, error);
    testData.status = 'failed';
    testData.error.push(`Process error: ${error.message}`);
  });

  // Send response immediately after starting the process
  res.json({
    testId: testIdInternal,
    displayName: testId,
    status: 'started',
    message: 'Test execution started',
    liveView: testData.liveView,
    reportDir: reportDirRel,
  });
  
  } catch (error) {
    // Ensure we always return JSON, even on errors
    console.error('[ERROR] Error in /api/test/run:', error);
    console.error('[ERROR] Stack:', error.stack);
    
    // If response hasn't been sent yet, send error response
    if (!res.headersSent) {
      res.status(500).json({
        error: error.message || 'Internal server error',
        testId: null,
        status: 'error',
        message: 'Failed to start test execution'
      });
    }
  }
});

// Stop test
app.post('/api/test/stop/:testId', (req, res) => {
  const { testId } = req.params;
  const testData = runningTests.get(testId);
  
  console.log(`[${testId}] Stop request received`);
  
  if (!testData) {
    console.log(`[${testId}] Test not found in runningTests`);
    return res.status(404).json({ error: 'Test not found' });
  }
  
  if (!testData.process) {
    console.log(`[${testId}] Test process not found`);
    return res.status(404).json({ error: 'Test process not found' });
  }
  
    try {
    // Free headed live-view slot for this user
    try {
      releaseLiveSession(testId);
    } catch (e) {
      console.warn(`[${testId}] releaseLiveSession on stop: ${e.message}`);
    }

    // Kill the process and all its children
    const pid = testData.process.pid;
    console.log(`[${testId}] Attempting to kill process PID: ${pid}`);
    
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', pid, '/T', '/F'], { shell: true });
    } else {
      // Try to kill the process group
      try {
        // First try SIGTERM
        process.kill(pid, 'SIGTERM');
        console.log(`[${testId}] Sent SIGTERM to PID ${pid}`);
      } catch (e) {
        console.error(`[${testId}] Error sending SIGTERM:`, e.message);
      }
      
      // Force kill after 1 second if still running
      setTimeout(() => {
        try {
          process.kill(pid, 'SIGKILL');
          console.log(`[${testId}] Sent SIGKILL to PID ${pid}`);
        } catch (e) {
          console.log(`[${testId}] Process ${pid} already terminated`);
        }
      }, 1000);
    }
    
    // Mark test as stopped
    testData.status = 'stopped';
    testData.endTime = new Date().toISOString();
    
    // Calculate duration
    if (testData.startTime) {
      const startTime = new Date(testData.startTime);
      const endTime = new Date(testData.endTime);
      testData.duration = Math.round((endTime - startTime) / 1000);
    }
    
    // Also try killing via testData.process.kill()
    try {
      testData.process.kill('SIGTERM');
    } catch (e) {
      console.error(`[${testId}] Error killing process directly:`, e.message);
    }
    
    testData.status = 'stopped';
    testData.endTime = new Date().toISOString();
    testData.output.push('\n[TEST STOPPED BY USER]\n');
    testData.process = null; // Remove process reference
    
    // Calculate duration
    if (testData.startTime) {
      const startTime = new Date(testData.startTime);
      const endTime = new Date(testData.endTime);
      testData.duration = Math.round((endTime - startTime) / 1000);
    }
    
    saveTestHistory(); // Persist after stop
    
    // Generate/update HTML report from partial results when test is stopped
    setTimeout(() => {
      generateReportForStoppedTest(testId, testData);
    }, 3000); // Wait 3 seconds for process to fully terminate and files to sync
    
    console.log(`[${testId}] Test stopped successfully`);
    res.json({ message: 'Test stopped successfully', status: 'stopped' });
  } catch (error) {
    console.error(`[${testId}] Error stopping test:`, error);
    res.status(500).json({ error: `Failed to stop test: ${error.message}` });
  }
});

// Generate HTML report for a stopped test from partial results
function generateReportForStoppedTest(testId, testData) {
  const testIdInternal = testData.id || testId;
  console.log(`[${testIdInternal}] Generating HTML report for stopped test...`);
  
  try {
    const baseDir = path.join(__dirname, '..');
    const htmlReportPath = path.join(baseDir, 'playwright-report', 'index.html');
    
    // Check if report already exists (might have partial results)
    if (fs.existsSync(htmlReportPath)) {
      const stats = fs.statSync(htmlReportPath);
      console.log(`[${testIdInternal}] HTML report exists (updated: ${stats.mtime}), archiving it...`);
      
      // Archive the existing report with lock
      archiveTestReportWithLock(testIdInternal, testData);
    } else {
      // Try to generate report from test results
      console.log(`[${testIdInternal}] No HTML report found, attempting to generate from test results...`);
      
      // Check if test-results directory exists with any results
      const testResultsDir = path.join(baseDir, 'test-results');
      if (fs.existsSync(testResultsDir)) {
        // Try to trigger report generation using Playwright's show-report command
        // This will generate a report from existing test results
        const reportProcess = spawn('npx', ['playwright', 'show-report', 'playwright-report'], {
          cwd: baseDir,
          shell: true,
          stdio: 'pipe'
        });
        
        reportProcess.on('close', (code) => {
          if (code === 0 || fs.existsSync(htmlReportPath)) {
            console.log(`[${testIdInternal}] HTML report generated successfully for stopped test`);
            archiveTestReportWithLock(testIdInternal, testData);
          } else {
            console.warn(`[${testIdInternal}] Could not generate HTML report for stopped test (code: ${code})`);
            // Still try to archive if report exists
            if (fs.existsSync(htmlReportPath)) {
              archiveTestReportWithLock(testIdInternal, testData);
            }
          }
        });
        
        reportProcess.on('error', (error) => {
          console.error(`[${testIdInternal}] Error generating report for stopped test:`, error);
        });
      } else {
        console.warn(`[${testIdInternal}] No test results found to generate report from`);
      }
    }
  } catch (error) {
    console.error(`[${testIdInternal}] Error in generateReportForStoppedTest:`, error);
  }
}

// Archive test report to a unique directory
// Archive test report with lock to prevent concurrent archiving
async function archiveTestReportWithLock(testIdInternal, testData) {
  return new Promise((resolve) => {
    const archiveTask = async () => {
      while (archivingLock) {
        // Wait for current archiving to complete
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      
      archivingLock = true;
      try {
        await archiveTestReport(testIdInternal, testData);
        // Wait longer to ensure test history file is written and flushed to disk
        // Also re-read the file to ensure we have the latest data
        await new Promise(resolve => setTimeout(resolve, 500));
        // Keep last N archived HTML reports (+ embedded videos in data/)
        const keepN = Math.max(1, parseInt(process.env.MAX_ARCHIVED_REPORTS || '10', 10) || 10);
        cleanupOldArchivedReports(keepN);
        cleanupOldPerRunDirs(keepN);
      } finally {
        archivingLock = false;
        // Process next item in queue if any
        if (archivingQueue.length > 0) {
          const nextTask = archivingQueue.shift();
          nextTask();
        }
        resolve();
      }
    };
    
    if (archivingLock) {
      archivingQueue.push(archiveTask);
    } else {
      archiveTask();
    }
  });
}

// Cleanup old archived reports, keeping only the last N (HTML + data/*.webm)
function cleanupOldArchivedReports(keepCount = 10) {
  try {
    const baseDir = path.join(__dirname, '..');
    const reportsDir = path.join(baseDir, 'playwright-report', 'archived');

    if (!fs.existsSync(reportsDir)) {
      return;
    }

    // Prefer history order; fall back to directory mtime so orphans still prune
    let keepTestIds = new Set();
    let allRuns = [];
    if (fs.existsSync(TEST_HISTORY_FILE)) {
      try {
        const history = JSON.parse(fs.readFileSync(TEST_HISTORY_FILE, 'utf-8'));
        allRuns = history
          .filter((run) => run.htmlReportPath && run.htmlReportPath.includes('/archived/'))
          .sort(
            (a, b) =>
              new Date(b.endTime || b.startTime) - new Date(a.endTime || a.startTime)
          );
        console.log(
          `[CLEANUP] History: ${history.length} runs, ${allRuns.length} with archived reports`
        );
      } catch (error) {
        console.error('[CLEANUP] Error reading test history file:', error);
      }
    }
    if (allRuns.length === 0) {
      loadTestHistory();
      allRuns = Array.from(runningTests.values())
        .filter((run) => run.htmlReportPath && run.htmlReportPath.includes('/archived/'))
        .sort(
          (a, b) =>
            new Date(b.endTime || b.startTime) - new Date(a.endTime || a.startTime)
        );
    }

    keepTestIds = new Set(
      allRuns
        .slice(0, keepCount)
        .map((run) => {
          const match = run.htmlReportPath.match(/archived\/([^/]+)\/index\.html/);
          return match ? match[1] : null;
        })
        .filter(Boolean)
    );

    const archivedDirs = fs
      .readdirSync(reportsDir)
      .map((name) => {
        const dirPath = path.join(reportsDir, name);
        try {
          const st = fs.statSync(dirPath);
          if (!st.isDirectory()) return null;
          return { name, mtime: st.mtimeMs };
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtime - a.mtime);

    // If history keep-set is thin, keep newest dirs by mtime up to keepCount
    if (keepTestIds.size < keepCount) {
      archivedDirs.slice(0, keepCount).forEach((d) => keepTestIds.add(d.name));
    }

    console.log(
      `[CLEANUP] Disk archived=${archivedDirs.length}, keep=${keepCount} → ${Array.from(keepTestIds).join(', ') || '(none)'}`
    );

    let removedCount = 0;
    archivedDirs.forEach((d) => {
      if (keepTestIds.has(d.name)) return;
      // Extra safety: if keep set is empty/short, only delete beyond newest keepCount by mtime
      if (keepTestIds.size === 0) {
        const rank = archivedDirs.findIndex((x) => x.name === d.name);
        if (rank < keepCount) return;
      }
      try {
        fs.rmSync(path.join(reportsDir, d.name), { recursive: true, force: true });
        console.log(`[CLEANUP] Removed old archived report: ${d.name}`);
        removedCount++;
      } catch (error) {
        console.error(`[CLEANUP] Error removing ${d.name}:`, error);
      }
    });

    console.log(
      removedCount > 0
        ? `[CLEANUP] Removed ${removedCount} old archives (keeping last ${keepCount})`
        : `[CLEANUP] No archive cleanup needed (${archivedDirs.length} on disk)`
    );
  } catch (error) {
    console.error('[CLEANUP] Error cleaning up old archived reports:', error);
  }
}

/** Prune per-run report/result dirs older than last N (mtime), keep newest. */
function cleanupOldPerRunDirs(keepCount = 10) {
  const baseDir = path.join(__dirname, '..');
  for (const rel of ['playwright-report-runs', 'test-results-runs']) {
    const root = path.join(baseDir, rel);
    if (!fs.existsSync(root)) continue;
    try {
      const dirs = fs
        .readdirSync(root)
        .map((name) => {
          const dirPath = path.join(root, name);
          try {
            const st = fs.statSync(dirPath);
            if (!st.isDirectory()) return null;
            return { name, mtime: st.mtimeMs };
          } catch {
            return null;
          }
        })
        .filter(Boolean)
        .sort((a, b) => b.mtime - a.mtime);

      if (dirs.length <= keepCount) {
        console.log(`[CLEANUP] ${rel}: ${dirs.length} dirs ≤ keep ${keepCount}`);
        continue;
      }

      let removed = 0;
      dirs.slice(keepCount).forEach((d) => {
        try {
          fs.rmSync(path.join(root, d.name), { recursive: true, force: true });
          removed++;
        } catch (err) {
          console.error(`[CLEANUP] Failed remove ${rel}/${d.name}:`, err.message);
        }
      });
      console.log(`[CLEANUP] ${rel}: removed ${removed}, kept newest ${keepCount}`);
    } catch (error) {
      console.error(`[CLEANUP] Error pruning ${rel}:`, error);
    }
  }
}

function archiveTestReport(testIdInternal, testData) {
  return new Promise((resolve) => {
    try {
      const baseDir = path.join(__dirname, '..');
      // Prefer per-run isolated report dir so concurrent users don't overwrite each other
      const runReportRel = testData?.reportDir || `playwright-report-runs/${testIdInternal}`;
      const runReportIndex = path.join(baseDir, runReportRel, 'index.html');
      const legacyReportIndex = path.join(baseDir, 'playwright-report', 'index.html');
      const sourceDir = fs.existsSync(runReportIndex)
        ? path.join(baseDir, runReportRel)
        : path.join(baseDir, 'playwright-report');
      const htmlReportPath = path.join(sourceDir, 'index.html');
      
      if (!fs.existsSync(htmlReportPath)) {
        console.warn(`[${testIdInternal}] Cannot archive: HTML report not found at ${htmlReportPath}`);
        if (testData) {
          testData.htmlReportPath = fs.existsSync(legacyReportIndex)
            ? '/playwright-report/index.html'
            : null;
        }
        resolve();
        return;
      }
      
      console.log(`[${testIdInternal}] Archiving report from ${sourceDir}`);
      
      const reportsDir = path.join(baseDir, 'playwright-report', 'archived');
      if (!fs.existsSync(reportsDir)) {
        fs.mkdirSync(reportsDir, { recursive: true });
      }
      
      // Create a unique directory for this test run
      const safeTestId = testIdInternal.replace(/[^a-zA-Z0-9]/g, '_');
      const archivedReportDir = path.join(reportsDir, safeTestId);
      
      // Remove existing archive for this test if it exists (to avoid stale data)
      if (fs.existsSync(archivedReportDir)) {
        console.log(`[${testIdInternal}] Removing existing archive directory: ${archivedReportDir}`);
        fs.rmSync(archivedReportDir, { recursive: true, force: true });
      }
      fs.mkdirSync(archivedReportDir, { recursive: true });
      
      // Copy THIS run's report directory (isolated path or legacy playwright-report)
      const copyRecursiveSync = (src, dest) => {
        const exists = fs.existsSync(src);
        if (!exists) return;
        
        const stats = fs.statSync(src);
        const isDirectory = stats.isDirectory();
        
        if (isDirectory) {
          if (!fs.existsSync(dest)) {
            fs.mkdirSync(dest, { recursive: true });
          }
          fs.readdirSync(src).forEach(childItemName => {
            // Skip the archived directory itself to avoid recursion
            if (childItemName === 'archived') return;
            copyRecursiveSync(
              path.join(src, childItemName),
              path.join(dest, childItemName)
            );
          });
        } else {
          fs.copyFileSync(src, dest);
        }
      };
      
      // Copy all contents except the archived directory
      console.log(`[${testIdInternal}] Starting to copy report files from ${sourceDir} to ${archivedReportDir}`);
      const itemsToCopy = fs.readdirSync(sourceDir).filter(item => item !== 'archived');
      console.log(`[${testIdInternal}] Items to copy: ${itemsToCopy.join(', ')}`);
      
      itemsToCopy.forEach(item => {
        const srcPath = path.join(sourceDir, item);
        const destPath = path.join(archivedReportDir, item);
        console.log(`[${testIdInternal}] Copying ${item} from ${srcPath} to ${destPath}`);
        copyRecursiveSync(srcPath, destPath);
      });

      // Also copy raw Playwright videos from per-run outputDir (backup next to HTML data/*.webm)
      const runOutputRel = testData?.outputDir || `test-results-runs/${testIdInternal}`;
      const runOutputAbs = path.join(baseDir, runOutputRel);
      const rawVideosDest = path.join(archivedReportDir, 'raw-videos');
      if (fs.existsSync(runOutputAbs)) {
        const copyVideosRecursive = (src, dest) => {
          if (!fs.existsSync(src)) return;
          const st = fs.statSync(src);
          if (st.isDirectory()) {
            fs.mkdirSync(dest, { recursive: true });
            fs.readdirSync(src).forEach((child) => {
              copyVideosRecursive(path.join(src, child), path.join(dest, child));
            });
            return;
          }
          if (/\.(webm|mp4|avi)$/i.test(src)) {
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.copyFileSync(src, dest);
          }
        };
        copyVideosRecursive(runOutputAbs, rawVideosDest);
        const videoCount = fs.existsSync(rawVideosDest)
          ? (() => {
              let n = 0;
              const walk = (d) => {
                fs.readdirSync(d).forEach((c) => {
                  const p = path.join(d, c);
                  if (fs.statSync(p).isDirectory()) walk(p);
                  else if (/\.(webm|mp4)$/i.test(c)) n++;
                });
              };
              walk(rawVideosDest);
              return n;
            })()
          : 0;
        console.log(
          `[${testIdInternal}] Copied ${videoCount} raw video(s) from ${runOutputRel} → archived/.../raw-videos`
        );
      }

      const dataDir = path.join(archivedReportDir, 'data');
      const dataVideos = fs.existsSync(dataDir)
        ? fs.readdirSync(dataDir).filter((f) => /\.webm$/i.test(f)).length
        : 0;
      console.log(
        `[${testIdInternal}] Archive HTML data/*.webm count=${dataVideos} (keep last ${process.env.MAX_ARCHIVED_REPORTS || 10} runs)`
      );
      
      // Verify the archived report was created successfully
      const archivedIndexPath = path.join(archivedReportDir, 'index.html');
      console.log(`[${testIdInternal}] Verifying archived report exists at ${archivedIndexPath}`);
      
      if (!fs.existsSync(archivedIndexPath)) {
        // List what was actually copied to help debug
        const copiedItems = fs.existsSync(archivedReportDir) ? fs.readdirSync(archivedReportDir) : [];
        console.error(`[${testIdInternal}] ❌ Archived report index.html not found at ${archivedIndexPath}`);
        console.error(`[${testIdInternal}] Copied items: ${copiedItems.join(', ')}`);
        console.error(`[${testIdInternal}] Source report exists: ${fs.existsSync(htmlReportPath)}`);
        console.error(`[${testIdInternal}] Archived directory exists: ${fs.existsSync(archivedReportDir)}`);
        console.error(`[${testIdInternal}] Archived directory contents: ${copiedItems.length > 0 ? copiedItems.join(', ') : 'empty'}`);
        throw new Error(`Archived report index.html not found at ${archivedIndexPath}. Copied items: ${copiedItems.join(', ')}`);
      }
      
      console.log(`[${testIdInternal}] ✅ Verified archived report exists at ${archivedIndexPath}`);
      
      // Store the archived report path in testData
      testData.htmlReportPath = `/playwright-report/archived/${safeTestId}/index.html`;
      
      // Save test history immediately and ensure it's written to disk
      saveTestHistory();
      // Force a sync to ensure file is written to disk before cleanup runs
      const fd = fs.openSync(TEST_HISTORY_FILE, 'r+');
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      
      console.log(`[${testIdInternal}] ✅ HTML report successfully archived to: ${testData.htmlReportPath}`);
      
      // Double-check the file exists before resolving
      if (!fs.existsSync(archivedIndexPath)) {
        throw new Error(`Archived report verification failed: ${archivedIndexPath} does not exist after archiving`);
      }
      
      resolve();
    } catch (error) {
      console.error(`[${testIdInternal}] Error archiving test report:`, error);
      // Don't set fallback path - let the endpoint handle missing archived reports
      if (testData) {
        // Only set fallback if we have an endTime to match by timestamp
        if (testData.endTime) {
          testData.htmlReportPath = null; // Let endpoint match by timestamp
        } else {
          testData.htmlReportPath = '/playwright-report/index.html';
        }
      }
      resolve(); // Resolve even on error to not block the queue
    }
  });
}

// Get all test runs
app.get('/api/test/runs', (req, res) => {
  // Reload from file to ensure we have latest data
  loadTestHistory();
  
  const runs = Array.from(runningTests.values())
    .map(test => ({
      id: test.id,
      displayName: test.displayName || test.id,
      status: test.status,
      startTime: test.startTime,
      endTime: test.endTime,
      duration: test.duration,
      environment: test.environment,
      browser: test.browser,
      testSuite: test.testSuite,
      progress: test.progress,
      logFile: test.logFileName || (test.logFile ? path.basename(test.logFile) : null),
      htmlReportPath: test.htmlReportPath || null, // Include report path if available
      summary: test.summary ? {
        workers: test.summary.workers || [],
        testSuites: test.summary.testSuites || [],
        httpStatusCodes: test.summary.httpStatusCodes || [],
        retries: test.summary.retries || 0,
        apiCalls: test.summary.apiCalls || 0,
        errors: test.summary.errors || 0
      } : null
    }))
    .sort((a, b) => new Date(b.startTime) - new Date(a.startTime)); // Sort by newest first
  
  res.json(runs);
});

// Get report URLs and check if they exist
app.get('/api/reports', (req, res) => {
  const baseDir = path.join(__dirname, '..');
  const htmlReportPath = path.join(baseDir, 'playwright-report', 'index.html');
  const htmlReportExists = fs.existsSync(htmlReportPath);
  
  // Try to match the HTML report with a test run based on modification time
  let matchingTestRun = null;
  if (htmlReportExists) {
    const reportStats = fs.statSync(htmlReportPath);
    const reportMtime = reportStats.mtime.getTime();
    
    // Load test history to find matching run
    loadTestHistory();
    const allRuns = Array.from(runningTests.values())
      .filter(run => run.endTime) // Only completed runs
      .sort((a, b) => new Date(b.endTime) - new Date(a.endTime)); // Newest first
    
    // Find the test run that ended closest to the report modification time
    // (within 5 minutes tolerance)
    const tolerance = 5 * 60 * 1000; // 5 minutes in milliseconds
    matchingTestRun = allRuns.find(run => {
      if (!run.endTime) return false;
      const runEndTime = new Date(run.endTime).getTime();
      const timeDiff = Math.abs(reportMtime - runEndTime);
      return timeDiff <= tolerance;
    });
    
    // If no exact match, use the most recent completed run
    if (!matchingTestRun && allRuns.length > 0) {
      matchingTestRun = allRuns[0];
    }
  }
  
  const reports = {
    html: {
      url: '/playwright-report/index.html',
      exists: htmlReportExists,
      name: 'HTML Report',
      description: matchingTestRun 
        ? `Playwright Test Results (${matchingTestRun.displayName || matchingTestRun.id})`
        : 'Playwright Test Results (Latest Generated Report)',
      testRun: matchingTestRun ? {
        id: matchingTestRun.id,
        displayName: matchingTestRun.displayName || matchingTestRun.id,
        endTime: matchingTestRun.endTime
      } : null
    },
    allure: {
      url: '/allure-report/index.html',
      exists: fs.existsSync(path.join(baseDir, 'allure-report', 'index.html')),
      name: 'Allure Report',
      description: 'Detailed Analysis'
    },
    logs: {
      url: '/test-results/logs.txt',
      exists: fs.existsSync(path.join(baseDir, 'test-results', 'logs.txt')),
      name: 'Simple Logs',
      description: 'Easy-to-Read Test Results'
    }
  };
  
  res.json(reports);
});

// Get test logs
app.get('/api/test/logs/:testId', (req, res) => {
  const { testId } = req.params;
  const testData = runningTests.get(testId);
  
  if (!testData || !testData.logFile) {
    return res.status(404).json({ error: 'Test log not found' });
  }
  
  if (fs.existsSync(testData.logFile)) {
    const logContent = fs.readFileSync(testData.logFile, 'utf8');
    res.json({ logFile: testData.logFile, content: logContent });
  } else {
    res.status(404).json({ error: 'Log file not found' });
  }
});

// List all test run logs
app.get('/api/test/logs', (req, res) => {
  const logDir = path.join(__dirname, '..', 'logs', 'test-runs');
  if (!fs.existsSync(logDir)) {
    return res.json({ logs: [] });
  }
  
  // Reload test history to get latest mappings
  loadTestHistory();
  
  // Create a map of log file names to test runs
  const logToTestMap = new Map();
  Array.from(runningTests.values()).forEach(test => {
    if (test.logFileName) {
      logToTestMap.set(test.logFileName, {
        displayName: test.displayName,
        status: test.status,
        environment: test.environment,
        browser: test.browser,
        testSuite: test.testSuite,
        progress: test.progress,
        startTime: test.startTime
      });
    }
  });
  
  const files = fs.readdirSync(logDir)
    .filter(f => f.endsWith('.log'))
    .map(f => {
      const filePath = path.join(logDir, f);
      const stats = fs.statSync(filePath);
      let testInfo = logToTestMap.get(f);
      
      // If no direct match, try to match by timestamp from old log files
      if (!testInfo) {
        // Old log format: test-test_TIMESTAMP_random-timestamp.log
        // Extract timestamp from filename
        const timestampMatch = f.match(/test-test_(\d+)_/);
        if (timestampMatch) {
          const logTimestamp = parseInt(timestampMatch[1]);
          // Find test run with matching start time (within 5 seconds)
          Array.from(runningTests.values()).forEach(test => {
            const testStartTime = new Date(test.startTime).getTime();
            if (Math.abs(testStartTime - logTimestamp) < 5000) {
              testInfo = {
                displayName: test.displayName,
                status: test.status,
                environment: test.environment,
                browser: test.browser,
                testSuite: test.testSuite,
                progress: test.progress,
                startTime: test.startTime
              };
            }
          });
        }
      }
      
      // Extract readable name from filename if no test info
      let displayName = f;
      if (testInfo) {
        displayName = testInfo.displayName;
      } else {
        // Try to extract from filename pattern: Suite_Env_Browser-timestamp.log
        // Remove .log extension and timestamp, then replace underscores with spaces
        const withoutExt = f.replace(/\.log$/, '');
        
        // Check if it's the new format: Suite_Env_Browser-timestamp
        if (withoutExt.includes('-') && !withoutExt.startsWith('test-test_')) {
          const parts = withoutExt.split('-');
          if (parts.length > 1) {
            // Remove last part (timestamp) and join the rest
            const nameParts = parts.slice(0, -1).join('-');
            displayName = nameParts.replace(/_/g, ' ').replace(/-/g, ' - ');
          }
        } else if (withoutExt.startsWith('test-test_')) {
          // Old format - try to extract timestamp and match to test run
          const timestampMatch = withoutExt.match(/test-test_(\d+)_/);
          if (timestampMatch) {
            const logTimestamp = parseInt(timestampMatch[1]);
            // Find test run with matching start time (within 5 seconds)
            let matched = false;
            Array.from(runningTests.values()).forEach(test => {
              const testStartTime = new Date(test.startTime).getTime();
              if (Math.abs(testStartTime - logTimestamp) < 5000) {
                displayName = test.displayName;
                testInfo = {
                  displayName: test.displayName,
                  status: test.status,
                  environment: test.environment,
                  browser: test.browser,
                  testSuite: test.testSuite,
                  progress: test.progress,
                  startTime: test.startTime
                };
                matched = true;
              }
            });
            if (!matched) {
              // If no match found, extract date from timestamp
              const logDate = new Date(logTimestamp);
              displayName = `Test Run - ${logDate.toLocaleDateString('en-GB')} ${logDate.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
            }
          } else {
            displayName = 'Legacy Test Run';
          }
        } else {
          // Fallback: just remove .log and replace underscores
          displayName = withoutExt.replace(/_/g, ' ');
        }
      }
      
      return {
        name: f,
        displayName: displayName,
        path: `/api/test/logs/file/${f}`,
        size: stats.size,
        modified: stats.mtime.toISOString(),
        testInfo: testInfo || null
      };
    })
    .sort((a, b) => new Date(b.modified) - new Date(a.modified))
    .slice(0, 15); // Keep only last 15 logs
  
  res.json({ logs: files });
});

// Serve log file
app.get('/api/test/logs/file/:filename', (req, res) => {
  const { filename } = req.params;
  const logFilePath = path.join(__dirname, '..', 'logs', 'test-runs', filename);
  
  if (fs.existsSync(logFilePath)) {
    res.sendFile(logFilePath);
  } else {
    res.status(404).json({ error: 'Log file not found' });
  }
});

// Log cleanup endpoint (can be called periodically)
app.post('/api/logs/cleanup', (req, res) => {
  try {
    cleanupTestRunLogs();
    cleanupTestArtifacts();
    const stats = getLogStats();
    res.json({ 
      success: true, 
      message: 'Log and artifact cleanup completed',
      stats 
    });
  } catch (error) {
    res.status(500).json({ 
      success: false, 
      error: error.message 
    });
  }
});

// Get log statistics
app.get('/api/logs/stats', (req, res) => {
  try {
    const stats = getLogStats();
    res.json(stats);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get failure analysis
app.get('/api/failures/analysis', (req, res) => {
  try {
    const insights = loadAndAnalyzeFailures();
    res.json(insights);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get HTML report URL for a specific test run
app.get('/api/test/report/:testId', (req, res) => {
  const { testId } = req.params;
  loadTestHistory();
  
  const testRun = runningTests.get(testId);
  if (!testRun) {
    return res.status(404).json({ error: 'Test run not found' });
  }
  
  // First, try to use the stored htmlReportPath
  if (testRun.htmlReportPath) {
    const fullPath = path.join(__dirname, '..', testRun.htmlReportPath.replace(/^\/playwright-report\//, 'playwright-report/'));
    if (fs.existsSync(fullPath)) {
      return res.json({ 
        url: testRun.htmlReportPath,
        exists: true,
        testRun: {
          id: testRun.id,
          displayName: testRun.displayName || testRun.id
        }
      });
    }
  }
  
  // If no htmlReportPath or it doesn't exist, try to find archived report by testId
  const baseDir = path.join(__dirname, '..');
  const safeTestId = testId.replace(/[^a-zA-Z0-9]/g, '_');
  const archivedReportPath = path.join(baseDir, 'playwright-report', 'archived', safeTestId, 'index.html');
  
  if (fs.existsSync(archivedReportPath)) {
    // Found archived report, update testRun and return it
    testRun.htmlReportPath = `/playwright-report/archived/${safeTestId}/index.html`;
    saveTestHistory();
    return res.json({ 
      url: testRun.htmlReportPath,
      exists: true,
      testRun: {
        id: testRun.id,
        displayName: testRun.displayName || testRun.id
      }
    });
  }
  
  // If no archived report exists, check if main report matches this test run's end time
  const mainReportPath = path.join(baseDir, 'playwright-report', 'index.html');
  if (fs.existsSync(mainReportPath) && testRun.endTime) {
    const reportStats = fs.statSync(mainReportPath);
    const reportMtime = reportStats.mtime.getTime();
    const runEndTime = new Date(testRun.endTime).getTime();
    const timeDiff = Math.abs(reportMtime - runEndTime);
    const tolerance = 5 * 60 * 1000; // 5 minutes
    
    // If the main report was generated around the same time as this test run ended, it's likely the correct report
    if (timeDiff <= tolerance) {
      return res.json({ 
        url: '/playwright-report/index.html',
        exists: true,
        note: 'Showing report (archived report not available for this test run)',
        testRun: {
          id: testRun.id,
          displayName: testRun.displayName || testRun.id
        }
      });
    }
  }
  
  // Last resort: return main report with a warning
  if (fs.existsSync(mainReportPath)) {
    return res.json({ 
      url: '/playwright-report/index.html',
      exists: true,
      note: '⚠️ Showing latest report (specific report for this test run not available)',
      testRun: {
        id: testRun.id,
        displayName: testRun.displayName || testRun.id
      }
    });
  }
  
  return res.status(404).json({ error: 'Report not found' });
});

// Teams bot API — opt-in (TEAMS_BOT_API_ENABLED=true); off while refining automation
const teamsBotApiEnabled =
  process.env.TEAMS_BOT_API_ENABLED === 'true' || process.env.TEAMS_BOT_API_ENABLED === '1';
if (teamsBotApiEnabled) {
  registerBotRoutes(app, {
    port: PORT,
    getTestById: (testId) => runningTests.get(testId) || null,
  });
} else {
  console.log('[BOT-API] Disabled (set TEAMS_BOT_API_ENABLED=true to enable)');
}

// Serve static reports
app.use('/playwright-report', express.static(path.join(__dirname, '..', 'playwright-report')));
app.use('/playwright-report-runs', express.static(path.join(__dirname, '..', 'playwright-report-runs')));
app.use('/allure-report', express.static(path.join(__dirname, '..', 'allure-report')));
app.use('/test-results', express.static(path.join(__dirname, '..', 'test-results')));
app.use('/test-results-runs', express.static(path.join(__dirname, '..', 'test-results-runs')));

// Serve React build in production, public folder in development
// This must come AFTER all API routes
if (process.env.NODE_ENV === 'production' && fs.existsSync(path.join(__dirname, 'dist'))) {
  app.use(express.static(path.join(__dirname, 'dist')));
  // Fallback to index.html for React Router
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'dist', 'index.html'));
  });
} else {
  // In development, serve the old HTML file from public
  app.use(express.static(path.join(__dirname, 'public')));
  app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });
}

// Global error handler - must be after all routes
app.use((err, req, res, next) => {
  console.error('[GLOBAL ERROR HANDLER]', err);
  console.error('[GLOBAL ERROR HANDLER] Stack:', err.stack);
  
  // Always return JSON, never HTML
  if (!res.headersSent) {
    res.status(err.status || 500).json({
      error: err.message || 'Internal server error',
      status: 'error',
      testId: null
    });
  }
});

// 404 handler for API routes - must be after all routes but before static middleware
app.use((req, res, next) => {
  // Only handle API routes that weren't matched
  if (req.path.startsWith('/api/')) {
    console.log(`[404 HANDLER] API route not found: ${req.method} ${req.path}`);
    return res.status(404).json({
      error: `API endpoint not found: ${req.method} ${req.path}`,
      status: 'not_found'
    });
  }
  next();
});

// Run log and artifact cleanup on startup and then every 24 hours
cleanupTestRunLogs();
cleanupTestArtifacts();
setInterval(() => {
  cleanupTestRunLogs();
  cleanupTestArtifacts();
}, 24 * 60 * 60 * 1000); // 24 hours

const LISTEN_HOST = process.env.HOST || '0.0.0.0';
app.listen(PORT, LISTEN_HOST, () => {
  const publicBase =
    (process.env.DASHBOARD_PUBLIC_URL || '').trim() || `http://localhost:${PORT}`;
  console.log(`\n🚀 Q2T Automation Control Dashboard on http://${LISTEN_HOST}:${PORT}`);
  console.log(`   Public URL: ${publicBase}\n`);
  if (process.env.NODE_ENV === 'production' && fs.existsSync(path.join(__dirname, 'dist'))) {
    console.log('📦 Serving React build from dist/');
  } else {
    console.log('🔧 Serving development files from public/');
  }

  startProdAllSuitesScheduler(PORT);

  // Log statistics on startup
  const stats = getLogStats();
  const testRunLogsSizeMB = (stats.testRunLogsSize / (1024 * 1024)).toFixed(2);
  const totalLogsSizeMB = (stats.totalLogsSize / (1024 * 1024)).toFixed(2);
  console.log(`📋 Log Statistics:`);
  console.log(`   - Test run logs: ${stats.testRunLogs} files (${testRunLogsSizeMB} MB)`);
  if (stats.testArtifacts !== undefined) {
    const testArtifactsSizeMB = (stats.testArtifactsSize / (1024 * 1024)).toFixed(2);
    console.log(`   - Test artifacts: ${stats.testArtifacts} files (${testArtifactsSizeMB} MB)`);
  }
  console.log(`   - Total logs size: ${totalLogsSizeMB} MB`);
  console.log(`   - Log retention: Max ${process.env.MAX_TEST_RUN_LOGS || 50} files, ${process.env.MAX_TEST_RUN_LOG_AGE_DAYS || 30} days`);
  if (stats.testArtifacts !== undefined) {
    console.log(`   - Artifact retention: Max ${process.env.MAX_TEST_ARTIFACTS_SIZE_MB || 500}MB, ${process.env.MAX_TEST_ARTIFACTS_AGE_DAYS || 7} days`);
  }
  console.log('');
});

