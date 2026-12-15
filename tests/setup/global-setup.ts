/**
 * Global Setup - Runs once before all tests
 * Handles: Test data preparation, environment validation, session warming
 */

import { FullConfig, chromium } from '@playwright/test';
import logger from '../../src/utils/logger';
import config from '../../src/config/env.config';
import * as fs from 'fs';
import * as path from 'path';
import { ensureStorageState } from '../../src/utils/auth-state';
import { T } from '../../src/config/timeouts';

async function globalSetup(_fullConfig: FullConfig) {
  logger.info('='.repeat(80));
  logger.info('🚀 Q2T AUTOMATION FRAMEWORK - GLOBAL SETUP');
  logger.info('='.repeat(80));
  
  // 1. Validate Environment Configuration
  logger.info('📋 Step 1: Validating environment configuration...');
  validateEnvironment();
  
  // 2. Prepare Test Directories
  logger.info('📁 Step 2: Preparing test directories...');
  prepareTestDirectories();
  
  // 3. Warm up session (pre-login for faster tests)
  logger.info('🔥 Step 3: Warming up session...');
  await warmUpSession();
  
  // 4. Generate Test Data
  logger.info('📊 Step 4: Generating test data...');
  await generateTestData();
  
  // 5. Health Check
  logger.info('🏥 Step 5: Running health checks...');
  await healthCheck();
  
  logger.info('='.repeat(80));
  logger.info('✅ GLOBAL SETUP COMPLETED SUCCESSFULLY');
  logger.info('='.repeat(80));
}

/**
 * Validate environment configuration
 */
function validateEnvironment() {
  const requiredVars = ['BASE_URL', 'API_BASE_URL'];
  const missing = requiredVars.filter(v => !process.env[v] && !config[v.toLowerCase()]);
  
  if (missing.length > 0) {
    logger.warn(`⚠️  Missing environment variables: ${missing.join(', ')}`);
    logger.warn('   Using default configuration values');
  }
  
  logger.info(`   Environment: ${process.env.ENV || 'staging'}`);
  logger.info(`   Base URL: ${config.baseUrl}`);
  logger.info(`   API URL: ${config.apiBaseUrl}`);

  const envName = (process.env.ENV || '').toLowerCase();
  const urls = `${process.env.BASE_URL || ''} ${process.env.API_BASE_URL || ''} ${config.baseUrl} ${config.apiBaseUrl}`.toLowerCase();
  const isProd =
    envName === 'production' ||
    envName === 'prod' ||
    urls.includes('quest2travel.in');
  if (isProd) {
    logger.warn(
      '[PROD_SUBMIT_BLOCKED] Production detected — funnel stops after Proceed for review; ' +
        'Submit Request is hard-blocked (live booking / money loss). Prefer staging/UAT for full E2E.'
    );
  }
}

/**
 * Prepare test directories
 */
function prepareTestDirectories() {
  const dirs = [
    'test-results',
    'test-results/screenshots',
    'test-results/videos',
    'test-results/traces',
    'test-results/performance',
    'test-data/generated',
    'allure-results',
  ];
  
  dirs.forEach(dir => {
    const fullPath = path.join(process.cwd(), dir);
    if (!fs.existsSync(fullPath)) {
      fs.mkdirSync(fullPath, { recursive: true });
      logger.info(`   Created directory: ${dir}`);
    }
  });
}

/**
 * Warm up session by pre-authenticating
 * This creates a shared auth state for faster test execution
 * Uses the new auth-state utility for consistency
 */
async function warmUpSession() {
  try {
    // Use the new utility to ensure storageState exists
    const success = await ensureStorageState();
    
    if (success) {
      logger.info('   ✅ Session warmed up and auth state saved');
    } else {
      logger.warn('   ⚠️  Session warm-up failed - tests will login individually');
    }
  } catch (error) {
    logger.warn(`   ⚠️  Session warm-up error: ${error}`);
  }
}

/**
 * Generate test data
 */
async function generateTestData() {
  const testData = {
    timestamp: new Date().toISOString(),
    environment: process.env.ENV || 'staging',
    testRun: {
      id: `run_${Date.now()}`,
      startTime: new Date().toISOString(),
    },
    users: [
      {
        username: config.testUser.username,
        role: 'employee',
        type: 'test',
      },
    ],
    travelData: {
      futureDate: getFutureDate(7),
      futureDatePlusWeek: getFutureDate(14),
      futureDatePlusMonth: getFutureDate(30),
    },
  };
  
  const dataFile = path.join(process.cwd(), 'test-data/generated/test-data.json');
  fs.writeFileSync(dataFile, JSON.stringify(testData, null, 2));
  logger.info('   ✅ Test data generated');
}

/**
 * Health check - verify APIs are accessible
 */
async function healthCheck() {
  try {
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    
    // Check base URL
    const page = await context.newPage();
    const response = await page.goto(config.baseUrl, { timeout: T.element });
    
    if (response && response.ok()) {
      logger.info(`   ✅ Base URL is accessible (${response.status()})`);
    } else {
      logger.warn(`   ⚠️  Base URL returned ${response?.status() || 'unknown'}`);
    }
    
    await browser.close();
  } catch (error) {
    logger.error(`   ❌ Health check failed: ${error}`);
  }
}

/**
 * Helper: Get future date
 */
function getFutureDate(daysFromNow: number): string {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  return date.toISOString().split('T')[0];
}

export default globalSetup;

