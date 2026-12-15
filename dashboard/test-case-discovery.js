/**
 * Test Case Discovery
 * Extracts individual test case names from test files
 */

const fs = require('fs');
const path = require('path');

/**
 * Extract test case names from a test file
 * Looks for patterns like: test('TC_NAME: Description', ...)
 * or test('Description', ...)
 */
function discoverTestCases(testFilePath) {
  const testCases = [];
  
  if (!fs.existsSync(testFilePath)) {
    console.warn(`[TEST_CASE_DISCOVERY] Test file not found: ${testFilePath}`);
    return testCases;
  }

  try {
    const content = fs.readFileSync(testFilePath, 'utf-8');
    
    // Match test declarations:
    // - test('TC_NAME: Description', ...)
    // - test('Description', ...)
    // - test.only('...', ...)
    // - test.skip('...', ...)
    // Also handle test.describe blocks
    // Use separate patterns for each quote type to handle nested quotes properly
    // Single quotes: test('...', ...) - can contain double quotes inside
    // Double quotes: test("...", ...) - can contain single quotes inside
    // Backticks: test(`...`, ...) - can contain any quotes inside
    
    const testPatterns = [
      // Single quotes - capture until closing single quote (allowing double quotes inside)
      /test(?:\.only|\.skip)?\s*\(\s*'((?:[^'\\]|\\.)*)'/g,
      // Double quotes - capture until closing double quote (allowing single quotes inside)
      /test(?:\.only|\.skip)?\s*\(\s*"((?:[^"\\]|\\.)*)"/g,
      // Backticks - capture until closing backtick
      /test(?:\.only|\.skip)?\s*\(\s*`((?:[^`\\]|\\.)*)`/g
    ];
    
    const describePatterns = [
      /test\.describe(?:\.serial|\.skip|\.only)?\s*\(\s*'((?:[^'\\]|\\.)*)'/g,
      /test\.describe(?:\.serial|\.skip|\.only)?\s*\(\s*"((?:[^"\\]|\\.)*)"/g,
      /test\.describe(?:\.serial|\.skip|\.only)?\s*\(\s*`((?:[^`\\]|\\.)*)`/g
    ];
    
    let match;
    
    // Extract test cases using all patterns
    testPatterns.forEach(pattern => {
      while ((match = pattern.exec(content)) !== null) {
        const testName = match[1].trim();
        if (testName && !testName.startsWith('before') && !testName.startsWith('after')) {
          testCases.push({
            name: testName,
            fullName: testName, // For grep matching
            id: testName.replace(/[^a-zA-Z0-9_]/g, '_') // Create a safe ID
          });
        }
      }
    });
    
    // Also extract describe blocks for nested structure
    const describeBlocks = [];
    describePatterns.forEach(pattern => {
      while ((match = pattern.exec(content)) !== null) {
        describeBlocks.push(match[1].trim());
      }
    });
    
    console.log(`[TEST_CASE_DISCOVERY] Found ${testCases.length} test cases in ${testFilePath}`);
    
  } catch (error) {
    console.error(`[TEST_CASE_DISCOVERY] Error reading test file ${testFilePath}:`, error.message);
  }
  
  return testCases;
}

/**
 * Get test cases for a test suite
 */
function getTestCasesForSuite(suiteKey, testSuites) {
  const suite = testSuites[suiteKey];
  if (!suite || !suite.path) {
    return [];
  }
  
  // Handle 'all' suite - return empty (too many test cases)
  if (suiteKey === 'all') {
    return [];
  }
  
  // If path points to a directory, scan all test files in it
  // If path points to a file, just scan that file
  // __dirname is dashboard/, so .. goes to q2t-automation/
  const testsDir = path.join(__dirname, '..');
  const fullPath = path.resolve(testsDir, suite.path);
  
  console.log(`[TEST_CASE_DISCOVERY] Suite key: ${suiteKey}`);
  console.log(`[TEST_CASE_DISCOVERY] Suite path: ${suite.path}`);
  console.log(`[TEST_CASE_DISCOVERY] Tests dir: ${testsDir}`);
  console.log(`[TEST_CASE_DISCOVERY] Full path: ${fullPath}`);
  console.log(`[TEST_CASE_DISCOVERY] Path exists: ${fs.existsSync(fullPath)}`);
  
  const testCases = [];
  
  if (!fs.existsSync(fullPath)) {
    console.error(`[TEST_CASE_DISCOVERY] Path does not exist: ${fullPath}`);
    console.error(`[TEST_CASE_DISCOVERY] Current working directory: ${process.cwd()}`);
    console.error(`[TEST_CASE_DISCOVERY] __dirname: ${__dirname}`);
    return testCases;
  }
  
  const stat = fs.statSync(fullPath);
  
  if (stat.isFile()) {
    // Single file - extract test cases
    console.log(`[TEST_CASE_DISCOVERY] Processing file: ${fullPath}`);
    const cases = discoverTestCases(fullPath);
    testCases.push(...cases);
  } else if (stat.isDirectory()) {
    // Directory - scan all test files
    console.log(`[TEST_CASE_DISCOVERY] Processing directory: ${fullPath}`);
    const files = fs.readdirSync(fullPath);
    files.forEach(file => {
      if (file.endsWith('.spec.ts') || file.endsWith('.test.ts')) {
        const filePath = path.join(fullPath, file);
        const cases = discoverTestCases(filePath);
        testCases.push(...cases);
      }
    });
  } else {
    console.error(`[TEST_CASE_DISCOVERY] Path is neither file nor directory: ${fullPath}`);
  }
  
  return testCases;
}

module.exports = {
  discoverTestCases,
  getTestCasesForSuite
};

