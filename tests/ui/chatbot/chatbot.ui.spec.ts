/**
 * Q2T.AI Assistance live UI tests.
 *
 * Same pattern as multi-case funnel suites (e.g. hotel-listing): login + home once
 * in beforeAll, then all prompts share one serial browser session.
 */

import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { ChatbotPage } from '../../../src/pages/chatbot.page';
import { DashboardPage } from '../../../src/pages/dashboard.page';
import { ensureLoggedIn } from '../../../src/utils/auth-helper';
import config from '../../../src/config/env.config';
import logger from '../../../src/utils/logger';
import { TEST_TIMEOUT_MS } from '../../../src/config/test-timeout';
import {
  attachFailureScreenshot,
  closeSerialContextAndAttachVideo,
  openSerialContextWithVideo,
} from '../../../src/utils/serial-context-artifacts';

test.describe.serial('Q2T.AI Assistance Chatbot UI Tests', () => {
  // Suite-level retry is owned by dashboard schedule; keep Playwright retries off
  test.describe.configure({ retries: 0 });
  test.setTimeout(TEST_TIMEOUT_MS);

  let context: BrowserContext;
  let page: Page;
  let chatbotPage: ChatbotPage;
  const failedTestInfos: import('@playwright/test').TestInfo[] = [];

  test.beforeAll(async ({ browser, browserName }, testInfo) => {
    test.skip(browserName !== 'chromium', 'Live chatbot suite runs in Chromium only');
    testInfo.setTimeout(TEST_TIMEOUT_MS);

    ({ context, page } = await openSerialContextWithVideo(browser, testInfo, config.baseUrl));

    const loggedIn = await ensureLoggedIn(page);
    expect(loggedIn).toBe(true);

    const dashboardPage = new DashboardPage(page);
    await dashboardPage.navigate();
    await dashboardPage.waitForDashboardLoad();
    expect(await dashboardPage.isOnDashboard()).toBe(true);

    chatbotPage = new ChatbotPage(page);
    logger.info('[CHATBOT] Shared session ready — login once for all prompts');
  });

  test.afterAll(async () => {
    await closeSerialContextAndAttachVideo(context, page, failedTestInfos, 'CHATBOT');
  });

  test.afterEach(async () => {
    const testInfo = test.info();
    if (testInfo.status === testInfo.expectedStatus) {
      return;
    }
    failedTestInfos.push(testInfo);
    await attachFailureScreenshot(page, testInfo, 'CHATBOT');
  });

  async function expectNonEmptyResponse(id: string, prompt: string): Promise<void> {
    logger.info(`[CHATBOT TEST] ${id}: submitting safe chatbot prompt`);

    const response = await chatbotPage.sendPromptAndWaitForResponse(prompt);

    expect(await chatbotPage.isUserPromptVisible(prompt)).toBe(true);
    expect(response.trim().length).toBeGreaterThan(0);
    logger.info(`[CHATBOT TEST] ${id}: non-empty assistant response verified`);
  }

  test('TC_CHATBOT_UI_001: chatbot returns a non-empty response for "Show my profile"', async () => {
    await expectNonEmptyResponse('TC_CHATBOT_UI_001', 'Show my profile');
  });

  test('TC_CHATBOT_UI_002: chatbot returns a non-empty response for "Show my upcoming trips"', async () => {
    await expectNonEmptyResponse('TC_CHATBOT_UI_002', 'Show my upcoming trips');
  });

  test('TC_CHATBOT_UI_003: chatbot returns a non-empty response for "Show my preferences"', async () => {
    await expectNonEmptyResponse('TC_CHATBOT_UI_003', 'Show my preferences');
  });

  test('TC_CHATBOT_UI_004: chatbot returns a non-empty response for "Show my documents"', async () => {
    await expectNonEmptyResponse('TC_CHATBOT_UI_004', 'Show my documents');
  });

  test('TC_CHATBOT_UI_005: chatbot returns a non-empty response for "Show my flight history"', async () => {
    await expectNonEmptyResponse('TC_CHATBOT_UI_005', 'Show my flight history');
  });
});
