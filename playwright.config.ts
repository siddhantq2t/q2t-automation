import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';
import path from 'path';

// Load environment-specific variables
const ENV = process.env.ENV || 'staging';
dotenv.config({ path: path.resolve(__dirname, `.env.${ENV}`) });

// Orch host must follow ENV — parent/dashboard process often keeps UAT IP in FLIGHTS_ORCH_BASE_URL
const FLIGHTS_ORCH_BY_ENV: Record<string, string> = {
  production: 'http://b2b-flights-orchestrator.prd.mmt.internal',
  prod: 'http://b2b-flights-orchestrator.prd.mmt.internal',
  uat: 'http://10.212.122.174:8002',
  staging: 'http://10.212.122.174:8002',
};
if (FLIGHTS_ORCH_BY_ENV[ENV]) {
  process.env.FLIGHTS_ORCH_BASE_URL = FLIGHTS_ORCH_BY_ENV[ENV];
}

/** Dashboard / CLI `--headed` — maximize real browser window (not tiny 1280×720 device preset). */
const isHeadedRun =
  process.argv.includes('--headed') ||
  process.env.HEADED === 'true' ||
  process.env.HEADED === '1';

/**
 * Playwright Configuration for Q2T Automation Framework
 * Supports: Staging, UAT, Production environments
 */
export default defineConfig({
  testDir: './tests',
  
  /* Max time one test can run — schedule retries escalate via PLAYWRIGHT_TEST_TIMEOUT_MS (3→6→12→15m) */
  timeout: (() => {
    const raw = Number(process.env.PLAYWRIGHT_TEST_TIMEOUT_MS);
    if (Number.isFinite(raw) && raw > 0) return Math.min(Math.max(Math.floor(raw), 60_000), 15 * 60 * 1000);
    return 3 * 60 * 1000;
  })(),
  
  /* Run tests in files in parallel */
  /* Note: fullyParallel is set to true, but test.describe.serial() will override this for serial test suites */
  fullyParallel: true,
  
  /* Fail the build on CI if you accidentally left test.only in the source code */
  forbidOnly: !!process.env.CI,
  
  /* Retry on CI only */
  retries: process.env.CI ? 2 : parseInt(process.env.TEST_RETRIES || '1'),
  
  /* Opt out of parallel tests on CI */
  workers: process.env.CI ? 1 : parseInt(process.env.WORKERS || '4'),
  
  /* Global setup and teardown */
  globalSetup: './tests/setup/global-setup.ts',
  globalTeardown: './tests/setup/global-teardown.ts',
  
  /* Reporter — do NOT pass CLI `--reporter` (overrides outputFolder → shared playwright-report/).
   * Dashboard sets REPORT_DIR / PLAYWRIGHT_OUTPUT_DIR per testId for HTML+webm retention. */
  reporter: (() => {
    const reps: any[] = [
      ['html', { outputFolder: process.env.REPORT_DIR || 'playwright-report', open: 'never' }],
      ['list'],
    ];
    if (process.env.GENERATE_ALLURE !== 'false' && process.env.GENERATE_ALLURE !== '0') {
      reps.push([
        'allure-playwright',
        { outputFolder: process.env.ALLURE_RESULTS_DIR || 'allure-results' },
      ]);
    }
    reps.push([
      'json',
      { outputFile: path.join(process.env.PLAYWRIGHT_OUTPUT_DIR || 'test-results', 'results.json') },
    ]);
    return reps;
  })(),

  /* Shared settings for all projects */
  use: {
    /* Base URL */
    baseURL: process.env.BASE_URL,
    
    /* Use stored authentication state (if available) - skip login for non-login tests */
    storageState: process.env.USE_AUTH_STATE !== 'false' && 
                  require('fs').existsSync('./test-data/.auth-state.json')
      ? './test-data/.auth-state.json'
      : undefined,
    
    /* Guide / capture mode: full trace + video so agent can replay manual session */
    trace:
      process.env.STOP_AT_REVIEW_PAGE === 'true' ||
      process.env.STOP_AT_LISTING_PAGE === 'true' ||
      process.env.FUNNEL_DYNAMIC === 'true' ||
      process.env.FUNNEL_CAPTURE === 'true'
        ? 'on'
        : 'on-first-retry',

    /* Screenshot on failure */
    screenshot: 'only-on-failure',

    /* Always record video (pass + fail) — attached to HTML / Allure report */
    video: 'on',
    
    /* Action timeout */
    actionTimeout: parseInt(process.env.ACTION_TIMEOUT || '10000'),
    
    /* Navigation timeout */
    navigationTimeout: parseInt(process.env.NAVIGATION_TIMEOUT || '30000'),
    
    /* Default desktop size; chromium project overrides for headed maximize */
    viewport: { width: 1920, height: 1080 },
    
    /* Ignore HTTPS errors */
    ignoreHTTPSErrors: true,
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: 'chromium',
      testIgnore: [
        '**/*.mobile.spec.ts', // Exclude all mobile test files
        '**/*.mobile.test.ts'   // Also exclude .mobile.test.ts files
      ],
      use: {
        ...devices['Desktop Chrome'],
        // Desktop Chrome preset is 1280×720 — that made headed look "minimized". Override.
        ...(isHeadedRun
          ? {
              // null viewport = use real window size (required with --start-maximized)
              viewport: null,
              deviceScaleFactor: undefined,
              launchOptions: {
                args: [
                  '--disable-blink-features=AutomationControlled',
                  '--start-maximized',
                  '--window-position=0,0',
                  // macOS often ignores --start-maximized; force large window as fallback
                  `--window-size=${process.env.SCREEN_WIDTH || '1920'},${process.env.SCREEN_HEIGHT || '1080'}`,
                ],
              },
            }
          : {
              viewport: { width: 1920, height: 1080 },
              launchOptions: {
                args: ['--disable-blink-features=AutomationControlled'],
              },
            }),
      },
    },
    {
      name: 'firefox',
      testIgnore: ['**/*.mobile.spec.ts'], // Exclude all mobile tests
      use: {
        ...devices['Desktop Firefox'],
        viewport: { width: 1920, height: 1080 },
      },
    },
    {
      name: 'webkit',
      testIgnore: ['**/*.mobile.spec.ts'], // Exclude all mobile tests
      use: {
        ...devices['Desktop Safari'],
        viewport: { width: 1920, height: 1080 },
      },
    },
    /* Mobile viewports - iPhone 15 (430x932) */
    {
      name: 'mobile-chrome',
      testMatch: ['**/*.mobile.spec.ts'], // Run all mobile test files
      use: { 
        ...devices['Pixel 5'],
        viewport: { width: 430, height: 932 }, // iPhone 15 dimensions
      },
    },
    {
      name: 'mobile-safari',
      testMatch: ['**/*.mobile.spec.ts'], // Run all mobile test files
      use: { 
        ...devices['iPhone 13'],
        viewport: { width: 430, height: 932 }, // iPhone 15 dimensions
      },
    },
  ],

  /* Folder for test artifacts */
  outputDir: process.env.PLAYWRIGHT_OUTPUT_DIR || 'test-results/',
});
