/**
 * Failure Root Cause Analyzer (JavaScript version for server.js)
 * Analyzes test failures to identify patterns, root causes, and provide insights
 */

const fs = require('fs');
const path = require('path');

/**
 * Analyze a single test failure
 */
function analyzeFailure(testName, error, metadata) {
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
    environment: metadata.environment || 'unknown',
    browser: metadata.browser || 'unknown',
    retryCount: metadata.retryCount || 0,
    duration: metadata.duration || 0,
    suggestions,
    confidence,
  };
}

/**
 * Categorize failure based on error message and stack trace
 */
function categorizeFailure(errorMessage, stackTrace) {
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
function analyzeFailurePatterns(failures) {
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
  const failureTypeMap = new Map();
  failures.forEach(failure => {
    const existing = failureTypeMap.get(failure.failureType) || [];
    existing.push(failure);
    failureTypeMap.set(failure.failureType, existing);
  });

  // Create patterns
  const patterns = Array.from(failureTypeMap.entries()).map(([type, typeFailures]) => {
    const testNames = [...new Set(typeFailures.map(f => f.testName))];
    const sortedByTime = typeFailures.sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
    const lastOccurrence = sortedByTime[0]?.timestamp || '';

    // Determine trend
    const recent = typeFailures.filter(
      f => new Date(f.timestamp).getTime() > Date.now() - 7 * 24 * 60 * 60 * 1000
    ).length;
    const older = typeFailures.length - recent;
    let trend = 'stable';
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
  });

  // Identify flaky tests
  const testFailureCount = new Map();
  failures.forEach(failure => {
    testFailureCount.set(
      failure.testName,
      (testFailureCount.get(failure.testName) || 0) + 1
    );
  });

  const flakyTests = Array.from(testFailureCount.entries())
    .filter(([_, count]) => count >= 2)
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
    failureRate: 0,
    trend: {
      last7Days,
      last30Days,
      change,
    },
  };
}

/**
 * Generate actionable recommendations
 */
function generateRecommendations(patterns, flakyTests) {
  const recommendations = [];

  const timeoutPattern = patterns.find(p => p.type === 'timeout');
  if (timeoutPattern && timeoutPattern.percentage > 20) {
    recommendations.push(
      `⚠️ High timeout failures (${timeoutPattern.percentage.toFixed(1)}%): Consider increasing timeout values or optimizing slow operations`
    );
  }

  const elementNotFoundPattern = patterns.find(p => p.type === 'element_not_found');
  if (elementNotFoundPattern && elementNotFoundPattern.percentage > 15) {
    recommendations.push(
      `🔍 High element not found failures (${elementNotFoundPattern.percentage.toFixed(1)}%): Review locator strategies and add explicit waits`
    );
  }

  if (flakyTests.length > 0) {
    recommendations.push(
      `🔄 ${flakyTests.length} flaky test(s) detected: Review and stabilize these tests or add retry logic`
    );
  }

  const networkPattern = patterns.find(p => p.type === 'network_error');
  if (networkPattern && networkPattern.percentage > 10) {
    recommendations.push(
      `🌐 Network errors detected (${networkPattern.percentage.toFixed(1)}%): Check API availability and network stability`
    );
  }

  const increasingPatterns = patterns.filter(p => p.trend === 'increasing');
  if (increasingPatterns.length > 0) {
    recommendations.push(
      `📈 ${increasingPatterns.length} failure type(s) showing increasing trend: Investigate recent changes`
    );
  }

  if (recommendations.length === 0) {
    recommendations.push('✅ No major patterns detected. Review individual failures for specific issues.');
  }

  return recommendations;
}

/**
 * Load and analyze failures from test results
 */
function loadAndAnalyzeFailures(testResultsDir = path.join(process.cwd(), 'test-results')) {
  try {
    // First check if we have a saved analysis
    const analysisFile = path.join(testResultsDir, 'failure-analysis.json');
    if (fs.existsSync(analysisFile)) {
      const saved = JSON.parse(fs.readFileSync(analysisFile, 'utf-8'));
      // Only use saved if it's recent (within last hour)
      if (saved.timestamp && new Date(saved.timestamp).getTime() > Date.now() - 60 * 60 * 1000) {
        return saved;
      }
    }

    const failures = [];
    const environment = process.env.ENV || 'unknown';

    // Check Playwright report data (most reliable source)
    const playwrightReportDir = path.join(process.cwd(), 'playwright-report');
    const reportDataFile = path.join(playwrightReportDir, 'data', 'report.json');
    
    if (fs.existsSync(reportDataFile)) {
      try {
        const reportData = JSON.parse(fs.readFileSync(reportDataFile, 'utf-8'));
        if (reportData.files && Array.isArray(reportData.files)) {
          reportData.files.forEach(file => {
            if (file.specs && Array.isArray(file.specs)) {
              file.specs.forEach(spec => {
                if (spec.tests && Array.isArray(spec.tests)) {
                  spec.tests.forEach(test => {
                    if (test.results && Array.isArray(test.results)) {
                      const failedResults = test.results.filter(r => r.status === 'failed');
                      failedResults.forEach(failedResult => {
                        const testName = `${path.basename(file.file)} > ${test.title}`;
                        failures.push(
                          analyzeFailure(
                            testName,
                            failedResult.error?.message || failedResult.error?.value || 'Test failed',
                            {
                              environment,
                              browser: failedResult.workerIndex ? `worker-${failedResult.workerIndex}` : 'unknown',
                              retryCount: failedResult.retry || 0,
                              duration: failedResult.duration || 0,
                              stackTrace: failedResult.error?.stack || failedResult.error?.value,
                            }
                          )
                        );
                      });
                    }
                  });
                }
              });
            }
          });
        }
      } catch (error) {
        console.error('[FAILURE_ANALYZER] Error parsing Playwright report:', error);
      }
    }

    // Check Allure results (most reliable for failure data)
    const allureResultsDir = path.join(process.cwd(), 'allure-results');
    if (fs.existsSync(allureResultsDir)) {
      try {
        const allureFiles = fs.readdirSync(allureResultsDir);
        // Allure result files end with -result.json
        const testResultFiles = allureFiles.filter(f => f.endsWith('-result.json'));
        
        testResultFiles.forEach(file => {
          try {
            const testResult = JSON.parse(fs.readFileSync(path.join(allureResultsDir, file), 'utf-8'));
            if (testResult.status === 'failed' || testResult.status === 'broken') {
              const testName = testResult.fullName || testResult.name || 'Unknown Test';
              const errorMessage = testResult.statusDetails?.message || testResult.statusDetails?.trace || 'Test failed';
              const stackTrace = testResult.statusDetails?.trace;
              
              // Avoid duplicates
              if (!failures.some(f => f.testName === testName && f.errorMessage === errorMessage)) {
                failures.push(
                  analyzeFailure(
                    testName,
                    errorMessage,
                    {
                      environment,
                      browser: testResult.labels?.find(l => l.name === 'browser')?.value || 'unknown',
                      retryCount: 0,
                      duration: testResult.stop - testResult.start || 0,
                      stackTrace: stackTrace,
                    }
                  )
                );
              }
            }
          } catch (error) {
            // Skip invalid JSON files
          }
        });
      } catch (error) {
        console.error('[FAILURE_ANALYZER] Error parsing Allure results:', error);
      }
    }

    // Also check test-results/results.json (Playwright JSON reporter)
    const resultsFile = path.join(testResultsDir, 'results.json');
    if (fs.existsSync(resultsFile)) {
      try {
        const results = JSON.parse(fs.readFileSync(resultsFile, 'utf-8'));
        if (results.suites && Array.isArray(results.suites)) {
          results.suites.forEach(suite => {
            if (suite.specs && Array.isArray(suite.specs)) {
              suite.specs.forEach(spec => {
                if (spec.tests && Array.isArray(spec.tests)) {
                  spec.tests.forEach(test => {
                    if (test.results && Array.isArray(test.results)) {
                      const failedResults = test.results.filter(r => r.status === 'failed');
                      failedResults.forEach(failedResult => {
                        const testName = `${spec.title || 'Unknown'} > ${test.title}`;
                        // Avoid duplicates
                        if (!failures.some(f => f.testName === testName && f.errorMessage === (failedResult.error?.message || ''))) {
                          failures.push(
                            analyzeFailure(
                              testName,
                              failedResult.error?.message || failedResult.error?.value || 'Test failed',
                              {
                                environment,
                                browser: failedResult.workerIndex ? `worker-${failedResult.workerIndex}` : 'unknown',
                                retryCount: failedResult.retry || 0,
                                duration: failedResult.duration || 0,
                                stackTrace: failedResult.error?.stack || failedResult.error?.value,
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
          });
        }
      } catch (error) {
        console.error('[FAILURE_ANALYZER] Error parsing results.json:', error);
      }
    }

    const insights = analyzeFailurePatterns(failures);
    
    // Calculate total tests from Allure results
    let totalTests = 0;
    if (fs.existsSync(allureResultsDir)) {
      try {
        const allureFiles = fs.readdirSync(allureResultsDir);
        const testResultFiles = allureFiles.filter(f => f.endsWith('-result.json'));
        totalTests = testResultFiles.length;
      } catch (error) {
        // Ignore errors
      }
    }
    
    // Calculate failure rate
    if (totalTests > 0) {
      insights.failureRate = (insights.totalFailures / totalTests) * 100;
    } else {
      // Fallback to summary if Allure count not available
      const summaryFile = path.join(testResultsDir, 'test-summary.json');
      if (fs.existsSync(summaryFile)) {
        try {
          const summary = JSON.parse(fs.readFileSync(summaryFile, 'utf-8'));
          if (summary.total && summary.total > 0) {
            insights.failureRate = (insights.totalFailures / summary.total) * 100;
          }
        } catch (error) {
          // Ignore summary parsing errors
        }
      }
    }

    // Add timestamp for caching
    insights.timestamp = new Date().toISOString();

    return insights;
  } catch (error) {
    console.error('[FAILURE_ANALYZER] Error loading failures:', error);
    return analyzeFailurePatterns([]);
  }
}

module.exports = {
  analyzeFailure,
  analyzeFailurePatterns,
  loadAndAnalyzeFailures,
  categorizeFailure,
};

