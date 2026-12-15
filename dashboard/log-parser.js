/**
 * Enhanced Log Parser
 * Parses Playwright test output and formats it for better readability
 * Shows: Worker numbers, Test suites, HTTP status codes, Retries, Status
 */

/**
 * Parse and format log line with enhanced information
 */
function parseLogLine(line, testData) {
  const timestamp = new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  
  // Extract worker/browser number from Playwright output
  // Pattern: [1/22] [chromium] › tests/ui/login/login.spec.ts:18:7
  const workerMatch = line.match(/\[(\d+)\/(\d+)\]\s+\[([^\]]+)\]/);
  if (workerMatch) {
    const workerNum = workerMatch[1];
    const totalWorkers = workerMatch[2];
    const browser = workerMatch[3];
    return `[${timestamp}] [WORKER ${workerNum}/${totalWorkers}] [${browser.toUpperCase()}] ${line.replace(/\[(\d+)\/(\d+)\]\s+\[([^\]]+)\]\s*/, '').trim()}`;
  }
  
  // Extract HTTP status codes
  // Pattern: Status: 200, Status: 404, etc.
  const statusMatch = line.match(/Status:\s*(\d{3})|HTTP Status:\s*(\d{3})|\[API.*\]\s*Status:\s*(\d{3})/i);
  if (statusMatch) {
    const status = statusMatch[1] || statusMatch[2] || statusMatch[3];
    const statusCode = parseInt(status);
    let statusIcon = '✅';
    let statusLabel = 'SUCCESS';
    
    if (statusCode >= 200 && statusCode < 300) {
      statusIcon = '✅';
      statusLabel = '2xx';
    } else if (statusCode >= 400 && statusCode < 500) {
      statusIcon = '⚠️';
      statusLabel = '4xx';
    } else if (statusCode >= 500) {
      statusIcon = '❌';
      statusLabel = '5xx';
    } else if (statusCode >= 300 && statusCode < 400) {
      statusIcon = '🔄';
      statusLabel = '3xx';
    }
    
    return `[${timestamp}] ${statusIcon} [HTTP ${statusLabel}] Status: ${statusCode} - ${line.trim()}`;
  }
  
  // Extract retry information
  // Pattern: retry #1, retry 1, Retry 1/2, etc.
  const retryMatch = line.match(/retry\s*#?(\d+)|Retry\s*(\d+)\/(\d+)/i);
  if (retryMatch) {
    const retryNum = retryMatch[1] || retryMatch[2];
    const maxRetries = retryMatch[3] || '?';
    return `[${timestamp}] 🔄 [RETRY ${retryNum}/${maxRetries}] ${line.trim()}`;
  }
  
  // Extract test suite information
  // Pattern: tests/ui/login, tests/api/dashboard, etc.
  const suiteMatch = line.match(/tests\/(ui|api|e2e|advanced)\/([^\/\s]+)/);
  if (suiteMatch) {
    const suiteType = suiteMatch[1].toUpperCase();
    const suiteName = suiteMatch[2].toUpperCase();
    return `[${timestamp}] [${suiteType}:${suiteName}] ${line.trim()}`;
  }
  
  // Extract test status (passed, failed, skipped)
  if (line.includes('passed') || line.includes('✓')) {
    return `[${timestamp}] ✅ [PASSED] ${line.trim()}`;
  }
  if (line.includes('failed') || line.includes('✗') || line.includes('×')) {
    return `[${timestamp}] ❌ [FAILED] ${line.trim()}`;
  }
  if (line.includes('skipped') || line.includes('⏭')) {
    return `[${timestamp}] ⏭️ [SKIPPED] ${line.trim()}`;
  }
  
  // Extract API call information
  if (line.includes('[API POST]') || line.includes('[API GET]') || line.includes('[API PUT]') || line.includes('[API DELETE]')) {
    return `[${timestamp}] 🌐 [API CALL] ${line.trim()}`;
  }
  
  // Extract login information
  if (line.includes('[LOGIN') || line.includes('login')) {
    return `[${timestamp}] 🔐 [LOGIN] ${line.trim()}`;
  }
  
  // Extract error information
  if (line.includes('Error:') || line.includes('error') || line.includes('ERROR')) {
    return `[${timestamp}] ❌ [ERROR] ${line.trim()}`;
  }
  
  // Default: just add timestamp
  return `[${timestamp}] ${line.trim()}`;
}

/**
 * Parse test progress from output
 */
function parseTestProgress(output, currentProgress) {
  const progress = { ...currentProgress };
  
  // Extract worker information
  const workerMatch = output.match(/\[(\d+)\/(\d+)\]/);
  if (workerMatch) {
    progress.currentWorker = parseInt(workerMatch[1]);
    progress.totalWorkers = parseInt(workerMatch[2]);
  }
  
  // Playwright end-summary only: "24 passed" / "2 failed" / "1 skipped".
  // Do NOT match list-reporter "✘  5 [chromium]" (test index) or prose "SELECT ×2".
  const passedMatch = output.match(/\b(\d+)\s+passed\b/);
  const failedMatch = output.match(/\b(\d+)\s+failed\b/);
  const skippedMatch = output.match(/\b(\d+)\s+skipped\b/);
  
  if (passedMatch) progress.passed = parseInt(passedMatch[1], 10);
  if (failedMatch) progress.failed = parseInt(failedMatch[1], 10);
  if (skippedMatch) progress.skipped = parseInt(skippedMatch[1], 10);
  
  // Calculate completed tests (passed + failed + skipped)
  const completed = (progress.passed || 0) + (progress.failed || 0) + (progress.skipped || 0);
  
  // Extract total tests from Playwright output
  const totalMatch = output.match(/Total:\s*(\d+)\s+tests|Running\s*(\d+)\s+tests|(\d+)\s+tests\s+to\s+run/i);
  if (totalMatch) {
    const totalFromOutput = parseInt(totalMatch[1] || totalMatch[2] || totalMatch[3]);
    if (totalFromOutput > 0) {
      // Only update total if it's larger than current total OR if we have no total yet
      if (progress.total === 0 || totalFromOutput > progress.total) {
        progress.total = totalFromOutput;
      }
    }
  }
  
  // CRITICAL: Ensure total is always >= completed tests
  // This prevents 105% or similar issues
  if (completed > 0) {
    // If we have completed tests but no total, use completed as minimum total
    if (progress.total === 0) {
      progress.total = completed;
    } else if (completed > progress.total) {
      // If completed exceeds total, update total to match completed
      // This handles cases where Playwright reports fewer tests than actually run
      progress.total = completed;
    }
  }
  
  // Calculate running (tests that haven't completed yet)
  progress.running = Math.max(0, progress.total - completed);
  
  return progress;
}

/**
 * Extract summary information from logs
 */
function extractLogSummary(logs, testData) {
  const summary = {
    workers: [],
    testSuites: [],
    httpStatusCodes: [],
    retries: 0,
    apiCalls: 0,
    errors: 0,
    passed: 0,
    failed: 0,
    skipped: 0
  };
  
  const workersSet = new Set();
  const suitesSet = new Set();
  
  logs.forEach(line => {
    // Extract workers
    const workerMatch = line.match(/\[(\d+)\/(\d+)\]\s+\[([^\]]+)\]/);
    if (workerMatch) {
      const workerKey = `Worker ${workerMatch[1]} (${workerMatch[3]})`;
      if (!workersSet.has(workerKey)) {
        workersSet.add(workerKey);
        summary.workers.push(workerKey);
      }
    }
    
    // Extract test suites
    const suiteMatch = line.match(/tests\/(ui|api|e2e|advanced)\/([^\/\s]+)/);
    if (suiteMatch) {
      const suiteKey = `${suiteMatch[1]}/${suiteMatch[2]}`;
      if (!suitesSet.has(suiteKey)) {
        suitesSet.add(suiteKey);
        summary.testSuites.push(suiteKey);
      }
    }
    
    // Extract HTTP status codes
    const statusMatch = line.match(/Status:\s*(\d{3})|HTTP Status:\s*(\d{3})|\[API.*\]\s*Status:\s*(\d{3})/i);
    if (statusMatch) {
      const status = parseInt(statusMatch[1] || statusMatch[2] || statusMatch[3]);
      if (!isNaN(status)) {
        summary.httpStatusCodes.push(status);
      }
    }
    
    // Count retries
    if (line.match(/retry|Retry/i)) {
      summary.retries++;
    }
    
    // Count API calls
    if (line.includes('[API POST]') || line.includes('[API GET]') || line.includes('[API PUT]') || line.includes('[API DELETE]')) {
      summary.apiCalls++;
    }
    
    // Count errors
    if (line.includes('Error:') || line.includes('error') || line.includes('ERROR')) {
      summary.errors++;
    }
    
    // Count test results
    if (line.includes('passed') || line.includes('✓')) summary.passed++;
    if (line.includes('failed') || line.includes('✗') || line.includes('×')) summary.failed++;
    if (line.includes('skipped') || line.includes('⏭')) summary.skipped++;
  });
  
  return summary;
}

module.exports = {
  parseLogLine,
  parseTestProgress,
  extractLogSummary
};

