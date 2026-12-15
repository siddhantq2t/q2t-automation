/**
 * Auth State Utility
 * Handles checking and creating storageState automatically
 */

import { chromium } from '@playwright/test';
import { LoginPage } from '../pages/login.page';
import config from '../config/env.config';
import logger from './logger';
import * as fs from 'fs';
import * as path from 'path';
import { T } from '../config/timeouts';

const AUTH_FILE = path.join(process.cwd(), 'test-data/.auth-state.json');

/**
 * Check if storageState file exists and is valid
 */
export function isStorageStateValid(): boolean {
  try {
    if (!fs.existsSync(AUTH_FILE)) {
      return false;
    }

    const authState = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf-8'));

    if (!authState.cookies || !Array.isArray(authState.cookies)) {
      return false;
    }

    const sessionToken = authState.cookies.find(
      (cookie: { name: string; value?: string; expires?: number }) => cookie.name === 'Session-Token'
    );

    if (!sessionToken || !sessionToken.value) {
      return false;
    }

    if (sessionToken.expires && sessionToken.expires < Date.now() / 1000) {
      return false;
    }

    return true;
  } catch (error) {
    logger.warn(`[AUTH_STATE] Error checking storageState validity: ${error}`);
    return false;
  }
}

/**
 * Create storageState via UI login (POST /login returns HTML on UAT — API login is unreliable for warm-up)
 */
export async function createStorageState(
  username?: string,
  password?: string
): Promise<boolean> {
  try {
    const loginUsername = username || config.testUser.username;
    const loginPassword = password || config.testUser.password;

    logger.info(`[AUTH_STATE] Creating storageState for user: ${loginUsername}`);
    logger.info(`[AUTH_STATE] Environment: ${config.env}`);
    logger.info(`[AUTH_STATE] Base URL: ${config.baseUrl}`);

    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();
    const loginPage = new LoginPage(page);

    logger.info('[AUTH_STATE] Logging in via UI (reliable on UAT)...');
    await loginPage.navigate();
    await page.waitForSelector('input[name="username"]', { timeout: T.element });
    await loginPage.enterUsername(loginUsername);
    await loginPage.clickContinue();
    await page.waitForSelector('input[name="password"]', { timeout: T.element });
    await loginPage.enterPassword(loginPassword);
    await loginPage.clickLogin();

    await page.waitForURL(/\/(home|createRequest)/, { timeout: T.page }).catch(async () => {
      const hasToken = await loginPage.isLoggedIn();
      if (!hasToken) {
        throw new Error('UI login did not establish session');
      }
    });

    if (!page.url().includes('/home')) {
      await page.goto(`${config.baseUrl}/home/`, { waitUntil: 'domcontentloaded', timeout: T.page });
    }

    const hasSession = await loginPage.isLoggedIn();
    if (!hasSession) {
      logger.error('[AUTH_STATE] UI login completed but Session-Token cookie missing');
      await browser.close();
      return false;
    }

    const storageState = await context.storageState();
    const authDir = path.dirname(AUTH_FILE);
    if (!fs.existsSync(authDir)) {
      fs.mkdirSync(authDir, { recursive: true });
    }
    fs.writeFileSync(AUTH_FILE, JSON.stringify(storageState, null, 2));

    logger.info('[AUTH_STATE] ✅ StorageState created successfully via UI login');
    logger.info(`[AUTH_STATE] 📁 File: ${AUTH_FILE}`);

    await browser.close();
    return true;
  } catch (error) {
    logger.error(`[AUTH_STATE] Error creating storageState: ${error}`);
    return false;
  }
}

/**
 * Ensure storageState exists and is valid
 */
export async function ensureStorageState(
  username?: string,
  password?: string
): Promise<boolean> {
  if (isStorageStateValid()) {
    logger.info('[AUTH_STATE] ✅ StorageState exists and is valid');
    return true;
  }

  logger.info('[AUTH_STATE] ⚠️  StorageState missing or invalid, creating new one...');
  return await createStorageState(username, password);
}
