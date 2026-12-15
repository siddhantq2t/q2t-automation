/**
 * Failure Root Cause Analyzer
 * Analyzes test failures to identify patterns, root causes, and provide insights
 */

import fs from 'fs';
import path from 'path';

export interface FailureAnalysis {
  testName: string;
  failureType: FailureType;
  rootCause: string;
  errorMessage: string;
  stackTrace?: string;
  timestamp: string;
  environment: string;
  browser: string;
  retryCount: number;
  duration: number;
  suggestions: string[];
  confidence: 'high' | 'medium' | 'low';
}

export type FailureType =
  | 'timeout'
  | 'element_not_found'
  | 'assertion_failed'
  | 'network_error'
  | 'javascript_error'
  | 'navigation_error'
  | 'authentication_error'
  | 'flaky_test'
  | 'environment_issue'
  | 'data_issue'
  | 'unknown';

export interface FailurePattern {
  type: FailureType;
  count: number;
  percentage: number;
  tests: string[];
  trend: 'increasing' | 'decreasing' | 'stable';
  lastOccurrence: string;
}

export interface RootCauseInsights {
  totalFailures: number;
  uniqueFailures: number;
  patterns: FailurePattern[];
  flakyTests: string[];
  mostCommonCause: FailureType;
  recommendations: string[];
  failureRate: number;
  trend: {
    last7Days: number;
    last30Days: number;
    change: number; // percentage change
  };
}

/**
 * Analyze a single test failure
 */
export function analyzeFailure(
  testName: string,
  error: Error | string,
  metadata: {
    environment: string;
    browser: string;
    retryCount?: number;
    duration?: number;
    stackTrace?: string;
  }
): FailureAnalysis {
  const errorMessage = typeof error === 'string' ? error : error.message;
  const stackTrace = typeof error === 'string' ? undefined : error.stack || metadata.stackTrace;

  // Determine failure type and root cause
  const { failureType, rootCause, suggestions, confidence } = categorizeFailure(
    errorMessage,
    stackTrace
  );

  return {
    testName,
    failureType,
    rootCause,
    errorMessage,
    stackTrace,
    timestamp: new Date().toISOString(),
    environment: metadata.environment,
    browser: metadata.browser,
    retryCount: metadata.retryCount || 0,
    duration: metadata.duration || 0,
    suggestions,
    confidence,
  };
}

/**
 * Categorize failure based on error message and stack trace
 */
function categorizeFailure(
  errorMessage: string,
  stackTrace?: string
): {
  failureType: FailureType;
  rootCause: string;
  suggestions: string[];
  confidence: 'high' | 'medium' | 'low';
} {
  const errorLower = errorMessage.toLowerCase();
  const stackLower = stackTrace?.toLowerCase() || '';

  // Timeout errors
  if (
    errorLower.includes('timeout') ||
    errorLower.includes('exceeded') ||
    errorLower.includes('waiting for')
  ) {
    return {
      failureType: 'timeout',
      rootCause: 'Test exceeded maximum execution time or element wait timeout',
      suggestions: [
        'Increase timeout values in playwright.config.ts',
        'Check if application is slow or unresponsive',
        'Verify network connectivity',
        'Consider adding explicit waits for slow-loading elements',
      ],
      confidence: 'high',
    };
  }

  // Element not found errors
  if (
    errorLower.includes('locator') ||
    errorLower.includes('element') ||
    errorLower.includes('selector') ||
    errorLower.includes('not found') ||
    errorLower.includes('not visible') ||
    stackLower.includes('locator')
  ) {
    return {
      failureType: 'element_not_found',
      rootCause: 'UI element could not be located or is not visible',
      suggestions: [
        'Verify element selector is correct',
        'Check if element is dynamically loaded (add wait)',
        'Verify element is visible (not hidden by CSS)',
        'Check if element exists in current page context',
        'Consider using more stable locators (data-testid)',
      ],
      confidence: 'high',
    };
  }

  // Assertion failures
  if (
    errorLower.includes('assert') ||
    errorLower.includes('expected') ||
    errorLower.includes('actual') ||
    errorLower.includes('to be') ||
    errorLower.includes('to equal')
  ) {
    return {
      failureType: 'assertion_failed',
      rootCause: 'Test assertion did not match expected value',
      suggestions: [
        'Verify expected value is correct',
        'Check if application behavior changed',
        'Review test data and test conditions',
        'Add more detailed logging to understand actual vs expected',
      ],
      confidence: 'high',
    };
  }

  // Network errors
  if (
    errorLower.includes('network') ||
    errorLower.includes('fetch') ||
    errorLower.includes('connection') ||
    errorLower.includes('econnrefused') ||
    errorLower.includes('dns') ||
    errorLower.includes('certificate')
  ) {
    return {
      failureType: 'network_error',
      rootCause: 'Network request failed or connection issue',
      suggestions: [
        'Check network connectivity',
        'Verify API endpoints are accessible',
        'Check firewall or proxy settings',
        'Verify SSL certificates',
        'Check if service is down',
      ],
      confidence: 'high',
    };
  }

  // JavaScript errors
  if (
    errorLower.includes('javascript') ||
    errorLower.includes('js error') ||
    errorLower.includes('uncaught') ||
    errorLower.includes('syntax error') ||
    stackLower.includes('at ')
  ) {
    return {
      failureType: 'javascript_error',
      rootCause: 'JavaScript error occurred in the application',
      suggestions: [
        'Check browser console for errors',
        'Review application JavaScript code',
        'Check for browser compatibility issues',
        'Verify all dependencies are loaded',
      ],
      confidence: 'medium',
    };
  }

  // Navigation errors
  if (
    errorLower.includes('navigation') ||
    errorLower.includes('page.goto') ||
    errorLower.includes('redirect') ||
    errorLower.includes('404') ||
    errorLower.includes('500')
  ) {
    return {
      failureType: 'navigation_error',
      rootCause: 'Page navigation failed or redirected incorrectly',
      suggestions: [
        'Verify URL is correct',
        'Check if page requires authentication',
        'Verify page is accessible',
        'Check for redirect loops',
      ],
      confidence: 'high',
    };
  }

  // Authentication errors
  if (
    errorLower.includes('auth') ||
    errorLower.includes('login') ||
    errorLower.includes('unauthorized') ||
    errorLower.includes('forbidden') ||
    errorLower.includes('401') ||
    errorLower.includes('403')
  ) {
    return {
      failureType: 'authentication_error',
      rootCause: 'Authentication or authorization failed',
      suggestions: [
        'Verify credentials are correct',
        'Check if session expired',
        'Verify authentication flow',
        'Check token validity',
      ],
      confidence: 'high',
    };
  }

  // Default to unknown
  return {
    failureType: 'unknown',
    rootCause: 'Unable to determine specific root cause',
    suggestions: [
      'Review error message and stack trace',
      'Check test logs for more details',
      'Verify test environment setup',
      'Review recent code changes',
    ],
    confidence: 'low',
  };
}

/**
 * Analyze multiple failures to identify patterns
 */
export function analyzeFailurePatterns(
  failures: FailureAnalysis[]
): RootCauseInsights {
  if (failures.length === 0) {
    return {
      totalFailures: 0,
      uniqueFailures: 0,
      patterns: [],
      flakyTests: [],
      mostCommonCause: 'unknown',
      recommendations: [],
      failureRate: 0,
      trend: {
        last7Days: 0,
        last30Days: 0,
        change: 0,
      },
    };
  }

  // Group failures by type
  const failureTypeMap = new Map<FailureType, FailureAnalysis[]>();
  failures.forEach(failure => {
    const existing = failureTypeMap.get(failure.failureType) || [];
    existing.push(failure);
    failureTypeMap.set(failure.failureType, existing);
  });

  // Create patterns
  const patterns: FailurePattern[] = Array.from(failureTypeMap.entries()).map(
    ([type, typeFailures]) => {
      const testNames = [...new Set(typeFailures.map(f => f.testName))];
      const sortedByTime = typeFailures.sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );
      const lastOccurrence = sortedByTime[0]?.timestamp || '';

      // Determine trend (simplified - compare recent vs older)
      const recent = typeFailures.filter(
        f => new Date(f.timestamp).getTime() > Date.now() - 7 * 24 * 60 * 60 * 1000
      ).length;
      const older = typeFailures.length - recent;
      let trend: 'increasing' | 'decreasing' | 'stable' = 'stable';
      if (recent > older * 1.5) trend = 'increasing';
      else if (recent < older * 0.5) trend = 'decreasing';

      return {
        type,
        count: typeFailures.length,
        percentage: (typeFailures.length / failures.length) * 100,
        tests: testNames,
        trend,
        lastOccurrence,
      };
    }
  );

  // Identify flaky tests (tests that fail intermittently)
  const testFailureCount = new Map<string, number>();
  failures.forEach(failure => {
    testFailureCount.set(
      failure.testName,
      (testFailureCount.get(failure.testName) || 0) + 1
    );
  });

  const flakyTests = Array.from(testFailureCount.entries())
    .filter(([_, count]) => count >= 2) // Failed at least twice
    .map(([testName, _]) => testName);

  // Find most common cause
  const mostCommonCause = patterns.sort((a, b) => b.count - a.count)[0]?.type || 'unknown';

  // Generate recommendations
  const recommendations = generateRecommendations(patterns, flakyTests);

  // Calculate trends
  const now = Date.now();
  const last7Days = failures.filter(
    f => new Date(f.timestamp).getTime() > now - 7 * 24 * 60 * 60 * 1000
  ).length;
  const last30Days = failures.filter(
    f => new Date(f.timestamp).getTime() > now - 30 * 24 * 60 * 60 * 1000
  ).length;
  const previous7Days = failures.filter(
    f => {
      const time = new Date(f.timestamp).getTime();
      return time > now - 14 * 24 * 60 * 60 * 1000 && time <= now - 7 * 24 * 60 * 60 * 1000;
    }
  ).length;
  const change = previous7Days > 0 ? ((last7Days - previous7Days) / previous7Days) * 100 : 0;

  return {
    totalFailures: failures.length,
    uniqueFailures: new Set(failures.map(f => f.testName)).size,
    patterns: patterns.sort((a, b) => b.count - a.count),
    flakyTests,
    mostCommonCause,
    recommendations,
    failureRate: 0, // Will be calculated by caller with total test count
    trend: {
      last7Days,
      last30Days,
      change,
    },
  };
}

/**
 * Generate actionable recommendations based on failure patterns
 */
function generateRecommendations(
  patterns: FailurePattern[],
  flakyTests: string[]
): string[] {
  const recommendations: string[] = [];

  // Timeout recommendations
  const timeoutPattern = patterns.find(p => p.type === 'timeout');
  if (timeoutPattern && timeoutPattern.percentage > 20) {
    recommendations.push(
      `⚠️ High timeout failures (${timeoutPattern.percentage.toFixed(1)}%): Consider increasing timeout values or optimizing slow operations`
    );
  }

  // Element not found recommendations
  const elementNotFoundPattern = patterns.find(p => p.type === 'element_not_found');
  if (elementNotFoundPattern && elementNotFoundPattern.percentage > 15) {
    recommendations.push(
      `🔍 High element not found failures (${elementNotFoundPattern.percentage.toFixed(1)}%): Review locator strategies and add explicit waits`
    );
  }

  // Flaky test recommendations
  if (flakyTests.length > 0) {
    recommendations.push(
      `🔄 ${flakyTests.length} flaky test(s) detected: Review and stabilize these tests or add retry logic`
    );
  }

  // Network error recommendations
  const networkPattern = patterns.find(p => p.type === 'network_error');
  if (networkPattern && networkPattern.percentage > 10) {
    recommendations.push(
      `🌐 Network errors detected (${networkPattern.percentage.toFixed(1)}%): Check API availability and network stability`
    );
  }

  // Increasing trend recommendations
  const increasingPatterns = patterns.filter(p => p.trend === 'increasing');
  if (increasingPatterns.length > 0) {
    recommendations.push(
      `📈 ${increasingPatterns.length} failure type(s) showing increasing trend: Investigate recent changes`
    );
  }

  // General recommendations
  if (recommendations.length === 0) {
    recommendations.push('✅ No major patterns detected. Review individual failures for specific issues.');
  }

  return recommendations;
}

/**
 * Load and analyze failures from test results
 */
export function loadAndAnalyzeFailures(
  testResultsDir: string = path.join(process.cwd(), 'test-results')
): RootCauseInsights {
  try {
    const summaryFile = path.join(testResultsDir, 'test-summary.json');
    if (!fs.existsSync(summaryFile)) {
      return analyzeFailurePatterns([]);
    }

    const summary = JSON.parse(fs.readFileSync(summaryFile, 'utf-8'));
    const failures: FailureAnalysis[] = [];

    // Parse failures from summary
    if (summary.failures && Array.isArray(summary.failures)) {
      summary.failures.forEach((failure: any) => {
        failures.push(
          analyzeFailure(failure.testName || 'Unknown', failure.error || 'Unknown error', {
            environment: failure.environment || 'unknown',
            browser: failure.browser || 'unknown',
            retryCount: failure.retryCount || 0,
            duration: failure.duration || 0,
            stackTrace: failure.stackTrace,
          })
        );
      });
    }

    // Also check Playwright results directory
    const playwrightResultsDir = path.join(testResultsDir, '..', 'playwright-report');
    if (fs.existsSync(playwrightResultsDir)) {
      // Try to parse Playwright report data
      const dataFile = path.join(playwrightResultsDir, 'data', 'report.json');
      if (fs.existsSync(dataFile)) {
        try {
          const reportData = JSON.parse(fs.readFileSync(dataFile, 'utf-8'));
          if (reportData.files) {
            reportData.files.forEach((file: any) => {
              if (file.specs) {
                file.specs.forEach((spec: any) => {
                  if (spec.tests) {
                    spec.tests.forEach((test: any) => {
                      if (test.results && test.results.some((r: any) => r.status === 'failed')) {
                        const failedResult = test.results.find((r: any) => r.status === 'failed');
                        failures.push(
                          analyzeFailure(
                            `${file.file} > ${test.title}`,
                            failedResult.error?.message || 'Test failed',
                            {
                              environment: 'unknown',
                              browser: failedResult.workerIndex || 'unknown',
                              retryCount: failedResult.retry || 0,
                              duration: failedResult.duration || 0,
                              stackTrace: failedResult.error?.stack,
                            }
                          )
                        );
                      }
                    });
                  }
                });
              }
            });
          }
        } catch (error) {
          // Ignore parsing errors
        }
      }
    }

    const insights = analyzeFailurePatterns(failures);

    // Calculate failure rate if we have total test count
    if (summary.total && summary.total > 0) {
      insights.failureRate = (insights.totalFailures / summary.total) * 100;
    }

    return insights;
  } catch (error) {
    console.error('[FAILURE_ANALYZER] Error loading failures:', error);
    return analyzeFailurePatterns([]);
  }
}

/**
 * Save failure analysis to file
 */
export function saveFailureAnalysis(
  insights: RootCauseInsights,
  outputPath: string = path.join(process.cwd(), 'test-results', 'failure-analysis.json')
): void {
  try {
    const dir = path.dirname(outputPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(outputPath, JSON.stringify(insights, null, 2));
  } catch (error) {
    console.error('[FAILURE_ANALYZER] Error saving analysis:', error);
  }
}

