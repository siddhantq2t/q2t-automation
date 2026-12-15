export interface TestConfig {
  environment: 'staging' | 'uat' | 'production';
  browser: 'chromium' | 'firefox' | 'webkit' | 'mobile-chrome' | 'mobile-safari';
  testSuite: 'all' | string; // 'all' by default, add more as you create test suites
  customUsername?: string;
  customPassword?: string;
  workers: number;
  retries: number;
  headed: boolean;
  generateAllure: boolean;
  /**
   * Funnel debug modes (force headed + retries=0):
   * - normal: full E2E
   * - guide: stop at review — you drive; logs [GUIDE USER]/[GUIDE API]
   * - dynamic: auto until stuck, then pause
   * - capture: flow-capture.manual.spec → test-results/captures/*.json
   */
  flowMode?: 'normal' | 'guide' | 'dynamic' | 'capture';
  /** Master toggle: run INT listing sticky-bar contract checks inside MyBiz INT Sanity (default true) */
  includeListingChecks?: boolean;
  /** Master toggle: run INT review traveller contract checks inside MyBiz INT Sanity (default true) */
  includeReviewChecks?: boolean;
}

export interface TestRun {
  id: string;
  displayName: string;
  status: 'running' | 'completed' | 'failed' | 'stopped';
  startTime: string;
  endTime?: string;
  duration?: string;
  environment: string;
  browser: string;
  testSuite: string;
  progress: {
    total: number;
    passed: number;
    failed: number;
    skipped: number;
    running: number;
  };
  logFile?: string;
  logFileName?: string;
}

export interface Report {
  html?: { url: string; exists: boolean; name: string; description: string };
  allure?: { url: string; exists: boolean; name: string; description: string };
  json?: { url: string; exists: boolean; name: string; description: string };
  lastRun?: { url: string; exists: boolean; name: string; description: string };
}

export interface TestLog {
  name: string;
  displayName: string;
  path: string;
  size: number;
  modified: string;
  testInfo?: {
    displayName: string;
    status: string;
    environment: string;
    browser: string;
    testSuite: string;
    progress: {
      total: number;
      passed: number;
      failed: number;
      skipped: number;
    };
    startTime: string;
  };
}

