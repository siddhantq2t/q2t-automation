/**
 * Global Teardown - Runs once after all tests
 * Handles: Cleanup, report generation, result aggregation
 */

import { FullConfig } from '@playwright/test';
import logger from '../../src/utils/logger';
import * as fs from 'fs';
import * as path from 'path';
import { loadAndAnalyzeFailures, saveFailureAnalysis } from '../../src/utils/failure-analyzer';

async function globalTeardown(_fullConfig: FullConfig) {
  logger.info('='.repeat(80));
  logger.info('🏁 Q2T AUTOMATION FRAMEWORK - GLOBAL TEARDOWN');
  logger.info('='.repeat(80));
  
  // 1. Aggregate Test Results
  logger.info('📊 Step 1: Aggregating test results...');
  aggregateResults();
  
  // 2. Generate Performance Report
  logger.info('⚡ Step 2: Generating performance report...');
  generatePerformanceReport();
  
  // 3. Cleanup Temporary Files
  logger.info('🧹 Step 3: Cleaning up temporary files...');
  cleanup();
  
  // 4. Generate Summary
  logger.info('📋 Step 4: Generating test summary...');
  generateSummary();
  
  // 5. Generate Simple Logs
  logger.info('📝 Step 5: Generating simple logs...');
  generateSimpleLogs();
  
  // 6. Analyze Failures
  logger.info('🔍 Step 6: Analyzing test failures...');
  analyzeFailures();
  
  logger.info('='.repeat(80));
  logger.info('✅ GLOBAL TEARDOWN COMPLETED');
  logger.info('='.repeat(80));
}

/**
 * Aggregate test results from JSON reporter
 */
function aggregateResults() {
  try {
    const resultsFile = path.join(process.cwd(), 'test-results/results.json');
    
    if (fs.existsSync(resultsFile)) {
      const results = JSON.parse(fs.readFileSync(resultsFile, 'utf-8'));
      
      const summary = {
        total: results.suites?.reduce((acc: number, suite: any) => 
          acc + (suite.specs?.length || 0), 0) || 0,
        passed: 0,
        failed: 0,
        skipped: 0,
        flaky: 0,
      };
      
      logger.info(`   Total Tests: ${summary.total}`);
      logger.info(`   Results aggregated successfully`);
    } else {
      logger.warn('   No test results file found');
    }
  } catch (error) {
    logger.error(`   Error aggregating results: ${error}`);
  }
}

/**
 * Generate performance report
 */
function generatePerformanceReport() {
  try {
    const perfDir = path.join(process.cwd(), 'test-results/performance');
    const perfFiles = fs.existsSync(perfDir) ? fs.readdirSync(perfDir) : [];
    
    if (perfFiles.length > 0) {
      logger.info(`   Found ${perfFiles.length} performance metrics files`);
      
      // Aggregate performance data
      const perfData = perfFiles.map(file => {
        const data = JSON.parse(fs.readFileSync(path.join(perfDir, file), 'utf-8'));
        return data;
      });
      
      // Generate summary report
      const summaryFile = path.join(perfDir, 'performance-summary.json');
      fs.writeFileSync(summaryFile, JSON.stringify({
        timestamp: new Date().toISOString(),
        totalTests: perfData.length,
        metrics: perfData,
      }, null, 2));
      
      logger.info(`   ✅ Performance report generated`);
    } else {
      logger.info('   No performance data to aggregate');
    }
  } catch (error) {
    logger.error(`   Error generating performance report: ${error}`);
  }
}

/**
 * Cleanup temporary files
 */
function cleanup() {
  try {
    if (process.env.PAUSE_ON_FAILURE === 'true') {
      logger.info('   ⏸️  PAUSE_ON_FAILURE set — keeping auth state for next debug run');
    } else {
      // Remove auth state file (contains sensitive session data)
      const authFile = path.join(process.cwd(), 'test-data/.auth-state.json');
      if (fs.existsSync(authFile)) {
        fs.unlinkSync(authFile);
        logger.info('   ✅ Cleaned up auth state file');
      }
    }
    
    // Optional: Clean up old screenshots (keep last 100)
    // This helps manage disk space
    
    logger.info('   ✅ Cleanup completed');
  } catch (error) {
    logger.error(`   Error during cleanup: ${error}`);
  }
}

/**
 * Generate final summary
 */
function generateSummary() {
  const summary = {
    framework: 'Q2T Automation Framework',
    timestamp: new Date().toISOString(),
    environment: process.env.ENV || 'staging',
    reports: {
      html: 'playwright-report/index.html',
      logs: 'test-results/logs.txt',
      allure: 'allure-results/',
    },
    artifacts: {
      screenshots: 'test-results/screenshots/',
      videos: 'test-results/videos/',
      traces: 'test-results/traces/',
      performance: 'test-results/performance/',
    },
  };
  
  // Ensure test-results directory exists
  const testResultsDir = path.join(process.cwd(), 'test-results');
  if (!fs.existsSync(testResultsDir)) {
    fs.mkdirSync(testResultsDir, { recursive: true });
  }
  
  const summaryFile = path.join(testResultsDir, 'test-summary.json');
  fs.writeFileSync(summaryFile, JSON.stringify(summary, null, 2));
  
  // Also create .last-run.json for dashboard
  const lastRunFile = path.join(process.cwd(), 'test-results/.last-run.json');
  fs.writeFileSync(lastRunFile, JSON.stringify({
    ...summary,
    lastRunAt: new Date().toISOString(),
  }, null, 2));
  
  logger.info('');
  logger.info('   📊 TEST RUN SUMMARY:');
  logger.info(`   Environment: ${summary.environment}`);
  logger.info(`   HTML Report: ${summary.reports.html}`);
  logger.info(`   Simple Logs: ${summary.reports.logs}`);
  logger.info(`   Allure Results: ${summary.reports.allure}`);
  logger.info('');
}

/**
 * Generate simple, human-readable logs
 */
function generateSimpleLogs() {
  try {
    const testResultsDir = path.join(process.cwd(), 'test-results');
    const allureResultsDir = path.join(process.cwd(), 'allure-results');
    
    // Ensure test-results directory exists
    if (!fs.existsSync(testResultsDir)) {
      fs.mkdirSync(testResultsDir, { recursive: true });
    }
    
    let totalTests = 0;
    let passedTests = 0;
    let failedTests = 0;
    let skippedTests = 0;
    const testDetails: Array<{
      name: string;
      status: string;
      duration: number;
      error?: string;
    }> = [];
    
    // Read from Allure results (most reliable)
    if (fs.existsSync(allureResultsDir)) {
      const allureFiles = fs.readdirSync(allureResultsDir)
        .filter(f => f.endsWith('-result.json'));
      
      allureFiles.forEach(file => {
        try {
          const result = JSON.parse(
            fs.readFileSync(path.join(allureResultsDir, file), 'utf-8')
          );
          
          totalTests++;
          const testName = result.fullName || result.name || 'Unknown Test';
          const status = result.status || 'unknown';
          const duration = result.stop && result.start 
            ? Math.round((result.stop - result.start) / 1000) 
            : 0;
          
          let statusText = '';
          let errorMsg = '';
          
          if (status === 'passed') {
            statusText = 'PASSED';
            passedTests++;
          } else if (status === 'failed' || status === 'broken') {
            statusText = 'FAILED';
            failedTests++;
            errorMsg = result.statusDetails?.message || 
                      result.statusDetails?.trace?.split('\n')[0] || 
                      'Test failed';
            // Simplify error message for non-technical users
            if (errorMsg.includes('Timeout') || errorMsg.includes('timeout')) {
              errorMsg = 'Test took too long to complete';
            } else if (errorMsg.includes('Element') || errorMsg.includes('element')) {
              errorMsg = 'Could not find element on page';
            } else if (errorMsg.includes('Assertion') || errorMsg.includes('assertion')) {
              errorMsg = 'Expected result did not match actual result';
            } else if (errorMsg.includes('Network') || errorMsg.includes('network')) {
              errorMsg = 'Network connection issue';
            } else if (errorMsg.length > 80) {
              errorMsg = errorMsg.substring(0, 80) + '...';
            }
          } else if (status === 'skipped') {
            statusText = 'SKIPPED';
            skippedTests++;
          } else {
            statusText = 'UNKNOWN';
          }
          
          testDetails.push({
            name: testName,
            status: statusText,
            duration: duration,
            error: errorMsg || undefined,
          });
        } catch (error) {
          // Skip invalid files
        }
      });
    }
    
    // Also try to read from test-summary.json as fallback
    const summaryFile = path.join(testResultsDir, 'test-summary.json');
    if (totalTests === 0 && fs.existsSync(summaryFile)) {
      try {
        const summary = JSON.parse(fs.readFileSync(summaryFile, 'utf-8'));
        // If we have summary data but no test details, create a basic report
        if (summary.total !== undefined) {
          totalTests = summary.total || 0;
        }
      } catch (error) {
        // Ignore parsing errors
      }
    }
    
    // Generate simple log file (always create, even if empty)
    const logFile = path.join(testResultsDir, 'logs.txt');
    const lines: string[] = [];
    
    lines.push('='.repeat(70));
    lines.push('Q2T AUTOMATION TEST RESULTS');
    lines.push('='.repeat(70));
    lines.push('');
    lines.push(`Test Run Date: ${new Date().toLocaleString()}`);
    lines.push(`Environment: ${process.env.ENV || 'staging'}`);
    lines.push('');
    lines.push('SUMMARY:');
    lines.push(`  Total Tests: ${totalTests}`);
    lines.push(`  ✅ Passed: ${passedTests}`);
    lines.push(`  ❌ Failed: ${failedTests}`);
    lines.push(`  ⏭️ Skipped: ${skippedTests}`);
    lines.push('');
    
    if (totalTests > 0) {
      const passRate = Math.round((passedTests / totalTests) * 100);
      lines.push(`Success Rate: ${passRate}%`);
      lines.push('');
    } else {
      lines.push('No test results available.');
      lines.push('This may occur if tests did not complete or results were not generated.');
      lines.push('');
    }
    
    if (testDetails.length > 0) {
      lines.push('='.repeat(70));
      lines.push('TEST DETAILS:');
      lines.push('='.repeat(70));
      lines.push('');
      
      // Group by status
      const passed = testDetails.filter(t => t.status === 'PASSED');
      const failed = testDetails.filter(t => t.status === 'FAILED');
      const skipped = testDetails.filter(t => t.status === 'SKIPPED');
      
      if (passed.length > 0) {
        lines.push('✅ PASSED TESTS:');
        lines.push('-'.repeat(70));
        passed.forEach(test => {
          lines.push(`  ✓ ${test.name}`);
          if (test.duration > 0) {
            lines.push(`    Time: ${test.duration} seconds`);
          }
        });
        lines.push('');
      }
      
      if (failed.length > 0) {
        lines.push('❌ FAILED TESTS:');
        lines.push('-'.repeat(70));
        failed.forEach(test => {
          lines.push(`  ✗ ${test.name}`);
          if (test.duration > 0) {
            lines.push(`    Time: ${test.duration} seconds`);
          }
          if (test.error) {
            lines.push(`    Reason: ${test.error}`);
          }
        });
        lines.push('');
      }
      
      if (skipped.length > 0) {
        lines.push('⏭️ SKIPPED TESTS:');
        lines.push('-'.repeat(70));
        skipped.forEach(test => {
          lines.push(`  ⊘ ${test.name}`);
        });
        lines.push('');
      }
    }
    
    lines.push('='.repeat(70));
    lines.push('END OF REPORT');
    lines.push('='.repeat(70));
    
    // Always write the file, even if empty
    fs.writeFileSync(logFile, lines.join('\n'), 'utf-8');
    logger.info(`   ✅ Simple logs generated: ${logFile}`);
  } catch (error) {
    logger.error(`   Error generating simple logs: ${error}`);
    // Try to create an empty file at least
    try {
      const testResultsDir = path.join(process.cwd(), 'test-results');
      if (!fs.existsSync(testResultsDir)) {
        fs.mkdirSync(testResultsDir, { recursive: true });
      }
      const logFile = path.join(testResultsDir, 'logs.txt');
      fs.writeFileSync(logFile, 'No test results available.\n', 'utf-8');
    } catch (fallbackError) {
      // Ignore fallback errors
    }
  }
}

/**
 * Analyze test failures for root cause analysis
 */
function analyzeFailures() {
  try {
    logger.info('   Analyzing failure patterns...');
    const insights = loadAndAnalyzeFailures();
    
    if (insights.totalFailures > 0) {
      logger.info(`   Found ${insights.totalFailures} failure(s) across ${insights.uniqueFailures} unique test(s)`);
      logger.info(`   Most common cause: ${insights.mostCommonCause}`);
      logger.info(`   Flaky tests detected: ${insights.flakyTests.length}`);
      
      if (insights.recommendations.length > 0) {
        logger.info('   Recommendations:');
        insights.recommendations.forEach(rec => {
          logger.info(`     ${rec}`);
        });
      }
      
      // Save analysis
      saveFailureAnalysis(insights);
      logger.info('   ✅ Failure analysis saved');
    } else {
      logger.info('   ✅ No failures detected');
    }
  } catch (error) {
    logger.error(`   Error analyzing failures: ${error}`);
  }
}

export default globalTeardown;

