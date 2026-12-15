/**
 * @deprecated Prefer `hotel-dom-funnel-pages.sanity.spec.ts` (Hotel Dom Funnel Pages).
 * Kept for direct file runs; removed from dashboard catalog.
 *
 * TC_HOTEL_REVIEWS_* — Rating & Reviews section of the B2B MyBiz hotel details screen.
 *
 * Ported from fb_hotels_automation tests/hotelDetailPageReviewSection.spec.ts (6 tests: reviews
 * section, review distribution, individual reviews, read all reviews, review content, review
 * section navigation). Every legacy test called navigateToHotelDetailReviewSection(), i.e. the
 * full journey plus "click the reviews tab, else scroll to the bottom"; here reachHotelDetails()
 * plus openReviewsSection() run once in beforeAll and all six tests share the page serially.
 *
 * Ported faithfully: review content on UAT rotates, so counts stay tolerant and the two
 * conditional legacy assertions stay conditional. The one stale detail that could not be ported
 * verbatim is the reviewer-date probe, which pinned `November|December|2025|2024`; it now uses the
 * date-agnostic FUNNEL_HOTEL_CONTENT_SUITE.reviews.datePattern. Spots to tighten later are marked
 * // TODO(harden):
 */

import { test, expect, BrowserContext, Page } from '@playwright/test';
import { reachHotelDetails } from '../../../src/utils/hotel-journey';
import { HotelDetailsPage } from '../../../src/pages/hotel-details.page';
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

test.describe.serial('B2B Hotel Details Reviews Section', () => {
  test.describe.configure({ retries: 0 });
  test.setTimeout(TEST_TIMEOUT_MS);

  let context: BrowserContext;
  let page: Page;
  let details: HotelDetailsPage;
  const failedTestInfos: import('@playwright/test').TestInfo[] = [];

  test.beforeAll(async ({ browser }, testInfo) => {
    // describe-level test.setTimeout() does not apply to hooks, and the journey to the details
    // page takes well over the config's 60s default
    testInfo.setTimeout(TEST_TIMEOUT_MS);

    ({ context, page } = await openSerialContextWithVideo(browser, testInfo, config.baseUrl));
    await installProdSubmitNetworkGuard(page);

    const journey = await reachHotelDetails(page, testInfo, {
      dynamicLogging: process.env.FUNNEL_DYNAMIC === 'true',
    });
    for (const note of journey.notes) {
      testInfo.annotations.push({ type: 'travel-info-api', description: note });
    }

    details = new HotelDetailsPage(page);

    // Legacy navigateToHotelDetailReviewSection: click the reviews tab, else scroll to the bottom
    const openedViaTab = await details.openReviewsSection();
    testInfo.annotations.push({
      type: 'reviews-entry',
      description: openedViaTab
        ? 'Reviews opened via the Rating & Reviews tab'
        : 'No Rating & Reviews tab — scrolled to the reviews section',
    });
  });

  test.afterAll(async () => {
    await closeSerialContextAndAttachVideo(context, page, failedTestInfos, 'HOTEL REVIEWS');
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
    logger.error('[HOTEL REVIEWS DEBUG] TEST FAILED — browser session preserved');
    logger.error(`[HOTEL REVIEWS DEBUG] Error: ${errorMessage}`);
    logger.error(`[HOTEL REVIEWS DEBUG] URL at failure: ${currentUrl}`);
    logger.error('='.repeat(60));

    await attachFailureScreenshot(page, testInfo, 'HOTEL REVIEWS');

    if (currentUrl.includes('/funnel/hotels/')) {
      saveFunnelResumeState({
        url: currentUrl,
        step: currentUrl.includes('/review') ? 'review' : 'listing',
      });
    }

    if (process.env.PAUSE_ON_FAILURE === 'true') {
      // eslint-disable-next-line no-console
      console.log(
        '\n⏸️  Hotel reviews test failed — browser frozen. Fix in browser or tell the agent, then Resume.\n'
      );
      await page.pause();
    }
  });

  test('TC_HOTEL_REVIEWS_001: Verify the reviews section overall rating', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Verify the overall rating word, the numeric rating score and the ratings/reviews count label in the details reviews section',
      conditions: `User ${config.testUser.username}; ${FUNNEL_DOM_HOTEL_SANITY.city.search} domestic requisition; review content rotates so nothing is pinned to a property`,
      expectedBehavior:
        'A rating word is visible and at least one score plus one ratings/reviews count label render',
      uiComponent: 'B2B hotel funnel details — Rating & Reviews summary',
    });

    expect(await details.isOverallRatingWordVisible()).toBe(true);

    const scoreCount = await details.countRatingScores();
    logger.info(`[HOTEL REVIEWS] Rating score nodes: ${scoreCount}`);
    expect(scoreCount).toBeGreaterThan(0);

    const reviewCountElements = await details.countRatingCountLabels();
    logger.info(`[HOTEL REVIEWS] ratings/reviews count labels: ${reviewCountElements}`);
    expect(reviewCountElements).toBeGreaterThan(0);
  });

  test('TC_HOTEL_REVIEWS_002: Verify the review rating distribution', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Verify the rating category breakdown (Excellent / Very Good / Good / Average / Poor) and its percentage distribution',
      conditions:
        'The percentage breakdown is not rendered for properties with few reviews, so the legacy test kept it conditional',
      expectedBehavior: 'At least one rating category renders; percentages are optional',
      uiComponent: 'B2B hotel funnel details — rating distribution',
    });

    const categoryCount = await details.countRatingCategories();
    logger.info(`[HOTEL REVIEWS] Rating category nodes: ${categoryCount}`);
    expect(categoryCount).toBeGreaterThan(0);

    const percentageCount = await details.countRatingPercentages();
    logger.info(`[HOTEL REVIEWS] Rating percentage nodes: ${percentageCount}`);
    if (percentageCount > 0) {
      // TODO(harden): legacy assertion is vacuous — it only ran when the count was already > 0
      expect(percentageCount).toBeGreaterThan(0);
    }
  });

  test('TC_HOTEL_REVIEWS_003: Verify individual user reviews', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Verify the User Reviews heading, the individual review bodies and the reviewer dates',
      conditions:
        'Reviewer dates use the date-agnostic datePattern — the legacy November|December|2025|2024 probe went stale',
      expectedBehavior:
        'User Reviews heading is visible and at least one review body renders; dates are optional',
      uiComponent: 'B2B hotel funnel details — User Reviews list',
    });

    expect(await details.isUserReviewsHeadingVisible()).toBe(true);

    const reviewCount = await details.countReviewBodyTexts();
    logger.info(`[HOTEL REVIEWS] Review body nodes: ${reviewCount}`);
    expect(reviewCount).toBeGreaterThan(0);

    const reviewerCount = await details.countReviewerDates();
    logger.info(`[HOTEL REVIEWS] Reviewer date nodes: ${reviewerCount}`);
    if (reviewerCount > 0) {
      // TODO(harden): legacy assertion is vacuous — it only ran when the count was already > 0
      expect(reviewerCount).toBeGreaterThan(0);
    }
  });

  test('TC_HOTEL_REVIEWS_004: Read all reviews from the details page', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Click Read all Reviews when present and verify review content is still rendered afterwards',
      conditions:
        'Properties with few reviews show every review inline and render no Read all Reviews link',
      expectedBehavior:
        'Review bodies remain present after expanding; a missing link is logged, not failed',
      uiComponent: 'B2B hotel funnel details — Read all Reviews',
    });

    const readAllCount = await details.countReadAllReviewsLinks();
    logger.info(`[HOTEL REVIEWS] Read all Reviews links: ${readAllCount}`);

    if (readAllCount > 0) {
      await details.clickReadAllReviews();

      const additionalCount = await details.countReviewBodyTexts();
      logger.info(`[HOTEL REVIEWS] Review body nodes after expanding: ${additionalCount}`);
      expect(additionalCount).toBeGreaterThan(0);
    } else {
      // TODO(harden): legacy passed with zero assertions when the link was absent
      logger.info(
        '[HOTEL REVIEWS] Read all Reviews link not found, may already be showing all reviews'
      );
    }
  });

  test('TC_HOTEL_REVIEWS_005: Verify review content on the details page', async () => {
    addTestMetadata(test.info(), {
      purpose: 'Verify review headlines and the free-text review content keywords',
      conditions: `Headline and keyword patterns come from FUNNEL_HOTEL_CONTENT_SUITE.reviews, never hardcoded`,
      expectedBehavior: 'At least one review headline and one content keyword render',
      uiComponent: 'B2B hotel funnel details — review cards',
    });

    const titleCount = await details.countReviewTitles();
    logger.info(`[HOTEL REVIEWS] Review headline nodes: ${titleCount}`);
    expect(titleCount).toBeGreaterThan(0);

    const contentCount = await details.countReviewContentKeywords();
    logger.info(`[HOTEL REVIEWS] Review content keyword nodes: ${contentCount}`);
    expect(contentCount).toBeGreaterThan(0);
  });

  test('TC_HOTEL_REVIEWS_006: Verify review section navigation and loading', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Verify the reviews section stays visible and reviews keep rendering after scrolling to the bottom of the details page',
      conditions: `Section heading pattern ${String(CONTENT.reviews.sectionHeadingPattern)}`,
      expectedBehavior:
        'Reviews section heading is visible and review nodes are still present after scrolling',
      uiComponent: 'B2B hotel funnel details — Rating & Reviews section',
    });

    expect(await details.isReviewsSectionVisible()).toBe(true);

    await details.scrollToBottom();

    const reviewElementCount = await details.countAnyReviewNodes();
    logger.info(`[HOTEL REVIEWS] Review nodes after scrolling: ${reviewElementCount}`);
    expect(reviewElementCount).toBeGreaterThan(0);
  });
});
