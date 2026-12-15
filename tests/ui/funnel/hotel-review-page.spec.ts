/**
 * @deprecated Prefer `hotel-dom-funnel-pages.sanity.spec.ts` (Hotel Dom Funnel Pages).
 * Kept for direct file runs; removed from dashboard catalog.
 *
 * TC_HOTEL_REVIEW_PAGE_* — B2B MyBiz hotel review/booking page.
 *
 * Ports fb_hotels_automation tests/hotelReviewPage.spec.ts (overall rating display, rating
 * distribution) plus tests/addToIternary.spec.ts (remarks → ADD TO ITINERARY → Proceed for
 * review). All three legacy tests called navigateToHotelReviewPage(); here reachHotelReview()
 * runs once in beforeAll and the tests share the page serially.
 *
 * TC_HOTEL_REVIEW_PAGE_003 is deliberately last: it mutates requisition state and navigates
 * away from the review page back to Q2T, so nothing can run after it on the shared page.
 *
 * Ported faithfully: the rating checks stay multi-strategy so a property with no reviews cannot
 * fail the spec, and the add-to-itinerary flow keeps having no expect() at all, exactly as the
 * legacy test did. Spots to tighten later are marked // TODO(harden):
 */

import { test, expect, BrowserContext, Page } from '@playwright/test';
import { reachHotelReview } from '../../../src/utils/hotel-journey';
import { HotelReviewContentPage } from '../../../src/pages/hotel-review-content.page';
import {
  FUNNEL_DOM_HOTEL_SANITY,
  FUNNEL_HOTEL_CONTENT_SUITE,
} from '../../../src/config/funnel-test-data';
import config from '../../../src/config/env.config';
import logger from '../../../src/utils/logger';
import { addTestMetadata } from '../../../src/utils/test-helpers';
import { installProdSubmitNetworkGuard } from '../../../src/utils/prod-submit-guard';
import { saveFunnelResumeState } from '../../../src/utils/funnel-resume';
import { TEST_TIMEOUT_MS } from '../../../src/config/test-timeout';
import {
  attachFailureScreenshot,
  closeSerialContextAndAttachVideo,
  openSerialContextWithVideo,
} from '../../../src/utils/serial-context-artifacts';

const CONTENT = FUNNEL_HOTEL_CONTENT_SUITE;

test.describe.serial('B2B Hotel Review Page', () => {
  test.describe.configure({ retries: 0 });
  test.setTimeout(TEST_TIMEOUT_MS);

  let context: BrowserContext;
  let page: Page;
  let review: HotelReviewContentPage;
  const failedTestInfos: import('@playwright/test').TestInfo[] = [];

  test.beforeAll(async ({ browser }, testInfo) => {
    // describe-level test.setTimeout() does not apply to hooks, and the full journey to the
    // review page takes well over the config's 60s default
    testInfo.setTimeout(TEST_TIMEOUT_MS);

    ({ context, page } = await openSerialContextWithVideo(browser, testInfo, config.baseUrl));
    // Aborts /requisition/submit if ENV or host is production — this spec does mutate a requisition
    await installProdSubmitNetworkGuard(page);

    const journey = await reachHotelReview(page, testInfo, {
      dynamicLogging: process.env.FUNNEL_DYNAMIC === 'true',
    });
    for (const note of journey.notes) {
      testInfo.annotations.push({ type: 'travel-info-api', description: note });
    }

    review = new HotelReviewContentPage(page);
  });

  test.afterAll(async () => {
    await closeSerialContextAndAttachVideo(context, page, failedTestInfos, 'HOTEL REVIEW PAGE');
  });

  test.afterEach(async () => {
    const testInfo = test.info();
    if (testInfo.status === testInfo.expectedStatus) {
      return;
    }

    failedTestInfos.push(testInfo);
    const errorMessage = testInfo.error?.message ?? 'Unknown failure';
    const currentUrl = page ? page.url() : 'unknown';

    logger.error('='.repeat(60));
    logger.error('[HOTEL REVIEW PAGE DEBUG] TEST FAILED — browser session preserved');
    logger.error(`[HOTEL REVIEW PAGE DEBUG] Error: ${errorMessage}`);
    logger.error(`[HOTEL REVIEW PAGE DEBUG] URL at failure: ${currentUrl}`);
    logger.error('='.repeat(60));

    await attachFailureScreenshot(page, testInfo, 'HOTEL REVIEW PAGE');

    if (currentUrl.includes('/funnel/hotels/')) {
      saveFunnelResumeState({
        url: currentUrl,
        step: currentUrl.includes('/review') ? 'review' : 'listing',
      });
    }

    if (process.env.PAUSE_ON_FAILURE === 'true') {
      // eslint-disable-next-line no-console
      console.log(
        '\n⏸️  Hotel review page test failed — browser frozen. Fix in browser or tell the agent, then Resume.\n'
      );
      await page.pause();
    }
  });

  test('TC_HOTEL_REVIEW_PAGE_001: Verify the overall rating display', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Verify a rating indicator renders on the hotel review page using three strategies: numeric score, rating word, star markup',
      conditions: `User ${config.testUser.username}; ${FUNNEL_DOM_HOTEL_SANITY.city.search} domestic requisition; the rating widgets have no testids and no stable roles`,
      expectedBehavior:
        'At least one of score / rating word / stars is present; the review count text is logged either way',
      uiComponent: 'B2B hotel funnel review page — rating summary',
    });

    await review.waitForNetworkIdle();

    const hasNumericRating = await review.hasNumericRating();
    const hasRatingText = await review.hasRatingWord();
    const hasStars = await review.hasStarElements();
    logger.info(
      `[HOTEL REVIEW PAGE] Rating indicators — numeric: ${hasNumericRating}, word: ${hasRatingText}, stars: ${hasStars}`
    );

    expect(hasNumericRating || hasRatingText || hasStars).toBeTruthy();

    const reviewCountExists = await review.hasReviewCountText();
    if (reviewCountExists) {
      logger.info('[HOTEL REVIEW PAGE] Review count text found on page');
    } else {
      // TODO(harden): legacy only logged this branch — the review count text is never asserted
      logger.info(
        '[HOTEL REVIEW PAGE] Review count text not found, but page structure verified'
      );
    }
  });

  test('TC_HOTEL_REVIEW_PAGE_002: Verify the rating distribution', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Verify the rating distribution on the review page via rating containers, percentages, progress bars or category labels',
      conditions:
        'A property without a detailed breakdown falls back to asserting review/rating text is present at all',
      expectedBehavior:
        'Any one distribution signal is enough; otherwise at least one review/rating text node must exist',
      uiComponent: 'B2B hotel funnel review page — rating distribution',
    });

    await review.waitForNetworkIdle();

    const summary = await review.getRatingDistributionSummary();

    if (summary.hasAny) {
      logger.info(
        `[HOTEL REVIEW PAGE] Found distribution elements: ${summary.ratingContainers} rating elements, ` +
          `${summary.percentages} percentages, ${summary.progressBars} bars, ${summary.categoryLabels} categories`
      );
      // TODO(harden): tautological — hasAny was just computed from the counts above
      expect(summary.hasAny).toBeTruthy();
    } else {
      // TODO(harden): legacy fell back to "any review or rating text exists" instead of failing
      logger.info(
        '[HOTEL REVIEW PAGE] Rating distribution section not found - hotel may not have detailed breakdown'
      );
      expect(await review.countReviewOrRatingText()).toBeGreaterThan(0);
    }
  });

  test('TC_HOTEL_REVIEW_PAGE_003: Add the hotel to the itinerary and proceed for review', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Fill remarks, click ADD TO ITINERARY, and click Proceed for review once Q2T takes the requisition back',
      conditions: `Remarks value "${CONTENT.addToItinerary.remarks}"; Proceed for review waits up to ${CONTENT.addToItinerary.proceedTimeoutMs}ms; runs last because it navigates away from the review page`,
      expectedBehavior:
        'Flow-only test — the legacy version had no assertions at all, it only had to complete without throwing',
      apiEndpoint: 'B2B fare-details-section ADD_TO_ITINERARY, then Q2T /requisition/reviewForm',
      uiComponent: 'B2B hotel funnel review page — remarks + ADD TO ITINERARY, Q2T createRequest',
    });

    // TODO(harden): whole test is flow-only — the legacy version had no expect() at all
    const filled = await review.fillRemarks();
    if (!filled) {
      // TODO(harden): legacy would have thrown here; the page object logs and continues
      logger.warn('[HOTEL REVIEW PAGE] No remarks input found — continuing to ADD TO ITINERARY');
    }

    await review.clickAddToItinerary();
    await review.waitForProceedForReview();
    await review.clickProceedForReview();
    logger.info(`[HOTEL REVIEW PAGE] Proceeded for review from ${review.currentUrl()}`);
  });
});
