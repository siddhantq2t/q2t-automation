/**
 * Serial funnel specs use browser.newContext() in beforeAll.
 * That does NOT inherit playwright.config `use.video` / `use.screenshot` —
 * record + attach explicitly so HTML report gets artifacts on failure.
 */
import type { Browser, BrowserContext, Page, TestInfo } from '@playwright/test';
import logger from './logger';

export async function openSerialContextWithVideo(
  browser: Browser,
  testInfo: TestInfo,
  baseURL: string
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1920, height: 1080 },
    ignoreHTTPSErrors: true,
    recordVideo: {
      dir: testInfo.outputDir,
      size: { width: 1920, height: 1080 },
    },
  });
  const page = await context.newPage();
  return { context, page };
}

export async function attachFailureScreenshot(
  page: Page | undefined,
  testInfo: TestInfo,
  logLabel = 'serial-context'
): Promise<void> {
  if (!page) return;
  try {
    await testInfo.attach('screenshot', {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
  } catch (err) {
    logger.warn(`[${logLabel}] Could not attach screenshot: ${err}`);
  }
}

/** Finalize video (requires context.close) and attach to every failed test in the serial suite. */
export async function closeSerialContextAndAttachVideo(
  context: BrowserContext | undefined,
  page: Page | undefined,
  failedTestInfos: TestInfo[],
  logLabel = 'serial-context'
): Promise<void> {
  const video = page?.video();
  if (context) {
    await context.close();
  }
  if (!video || failedTestInfos.length === 0) return;
  try {
    const videoPath = await video.path();
    for (const info of failedTestInfos) {
      await info.attach('video', { path: videoPath, contentType: 'video/webm' });
    }
  } catch (err) {
    logger.warn(`[${logLabel}] Could not attach video: ${err}`);
  }
}
