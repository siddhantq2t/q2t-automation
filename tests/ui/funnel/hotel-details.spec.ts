/**
 * @deprecated Prefer `hotel-dom-funnel-pages.sanity.spec.ts` (Hotel Dom Funnel Pages).
 * Kept for direct file runs; removed from dashboard catalog.
 *
 * TC_HOTEL_DETAILS_* — B2B MyBiz hotel details screen content.
 *
 * Ported from fb_hotels_automation tests/hotelDetailPage.spec.ts (6 tests: hotel information,
 * room options, property rules, select room, navigate between sections, navigate to reviews).
 * Each legacy test called navigateToHotelDetailPage() and paid the full 3-5 minute journey;
 * here reachHotelDetails() runs once in beforeAll and all six tests share the page serially.
 *
 * TC_HOTEL_DETAILS_004 is deliberately last despite its ID: clicking Select navigates the shared
 * page to /funnel/hotels/review, so 005 and 006 would otherwise assert against the wrong screen.
 *
 * Ported faithfully: optional content still logs and continues, and the room-selection test
 * still passes when a property exposes no Select button. Spots to tighten later are marked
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

test.describe.serial('B2B Hotel Details Page', () => {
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
  });

  test.afterAll(async () => {
    await closeSerialContextAndAttachVideo(context, page, failedTestInfos, 'HOTEL DETAILS');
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
    logger.error('[HOTEL DETAILS DEBUG] TEST FAILED — browser session preserved');
    logger.error(`[HOTEL DETAILS DEBUG] Error: ${errorMessage}`);
    logger.error(`[HOTEL DETAILS DEBUG] URL at failure: ${currentUrl}`);
    logger.error('='.repeat(60));

    await attachFailureScreenshot(page, testInfo, 'HOTEL DETAILS');

    if (currentUrl.includes('/funnel/hotels/')) {
      saveFunnelResumeState({
        url: currentUrl,
        step: currentUrl.includes('/review') ? 'review' : 'listing',
      });
    }

    if (process.env.PAUSE_ON_FAILURE === 'true') {
      // eslint-disable-next-line no-console
      console.log(
        '\n⏸️  Hotel details test failed — browser frozen. Fix in browser or tell the agent, then Resume.\n'
      );
      await page.pause();
    }
  });

  test('TC_HOTEL_DETAILS_001: Verify hotel information on the details page', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Verify the details URL, hotel name, hotel images, description and check-in/check-out times on the MyBiz hotel details page',
      conditions: `User ${config.testUser.username}; ${FUNNEL_DOM_HOTEL_SANITY.city.search} domestic requisition; hotel inventory rotates daily so nothing is pinned to a property`,
      expectedBehavior:
        'URL contains details, hotel name and check-in/check-out are visible, at least one hotel image renders; description is optional',
      uiComponent: 'B2B hotel funnel details — hotel information block',
    });

    await expect(page).toHaveURL(/.*details.*/);

    expect(await details.isHotelNameVisible()).toBe(true);

    const imageCount = await details.countHotelImages();
    logger.info(`[HOTEL DETAILS] Hotel images found: ${imageCount}`);
    expect(imageCount).toBeGreaterThan(0);

    const descriptionVisible = await details.isDescriptionVisible();
    if (!descriptionVisible) {
      // TODO(harden): legacy swallowed this with .catch() and only logged — marketing copy is optional
      logger.info('[HOTEL DETAILS] Description may not be visible');
    }

    expect(await details.isCheckInOutVisible()).toBe(true);
  });

  test('TC_HOTEL_DETAILS_002: Verify room options on the details page', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Verify room types, room prices and the Select / Book Now call to action render in the room list',
      conditions:
        'Room names, price format and CTA label all come from FUNNEL_HOTEL_CONTENT_SUITE.room, never hardcoded',
      expectedBehavior: 'At least one room type, one price and one bookable CTA are present',
      uiComponent: 'B2B hotel funnel details — room list',
    });

    // TODO(harden): legacy slept a fixed 2s for the room list — wait on the room list instead
    await page.waitForTimeout(CONTENT.timeouts.optionalContentMs);

    const roomCount = await details.countRoomTypes();
    logger.info(`[HOTEL DETAILS] Room type nodes: ${roomCount}`);
    expect(roomCount).toBeGreaterThan(0);

    const priceCount = await details.countRoomPrices();
    logger.info(`[HOTEL DETAILS] Room price nodes: ${priceCount}`);
    expect(priceCount).toBeGreaterThan(0);

    const ctaCount = await details.countRoomCtaButtons();
    logger.info(`[HOTEL DETAILS] Select / Book Now buttons: ${ctaCount}`);
    expect(ctaCount).toBeGreaterThan(0);
  });

  test('TC_HOTEL_DETAILS_003: Verify property rules on the details page', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Scroll to the Property Rules section and verify the heading, the check-in/check-out rules and the guest profile rules',
      conditions: 'Guest profile rules are org/property dependent and may legitimately be absent',
      expectedBehavior:
        'Property Rules heading is visible and at least one Check In / Check Out rule renders',
      uiComponent: 'B2B hotel funnel details — Property Rules section',
    });

    await details.scrollToFraction(0.7);

    expect(await details.isPropertyRulesVisible()).toBe(true);

    const rulesCount = await details.countPropertyRuleCheckInOutLabels();
    logger.info(`[HOTEL DETAILS] Property rule Check In / Check Out nodes: ${rulesCount}`);
    expect(rulesCount).toBeGreaterThan(0);

    const guestRulesCount = await details.countGuestProfileRules();
    logger.info(`[HOTEL DETAILS] Guest profile rule nodes: ${guestRulesCount}`);
    if (guestRulesCount > 0) {
      // TODO(harden): legacy assertion is vacuous — it only ran when the count was already > 0
      expect(guestRulesCount).toBeGreaterThan(0);
    }
  });

  test('TC_HOTEL_DETAILS_005: Navigate between details page sections', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Click through the details page section tabs and verify the main content stays rendered after each switch',
      conditions: `At most ${CONTENT.sections.maxTabsToClick} tabs are clicked; when no tabs render the legacy test scrolled through the sections instead`,
      expectedBehavior: 'Main content remains visible after every tab click',
      uiComponent: 'B2B hotel funnel details — section tabs (span.lg:mr-14)',
    });

    const tabCount = await details.countSectionTabs();
    logger.info(`[HOTEL DETAILS] Tabs found with selector span.lg:mr-14: ${tabCount}`);

    if (tabCount > 0) {
      const clickable = Math.min(tabCount, CONTENT.sections.maxTabsToClick);
      for (let i = 0; i < clickable; i++) {
        await details.clickSectionTab(i);
        expect(await details.isMainContentVisible()).toBe(true);
      }
      logger.info(`[HOTEL DETAILS] Clicked ${clickable} of ${tabCount} section tab(s)`);
    } else {
      // TODO(harden): legacy scroll-only fallback asserts nothing about the sections
      await details.scrollThroughSections();
      logger.info('[HOTEL DETAILS] No section tabs — scrolled through the sections instead');
    }
  });

  test('TC_HOTEL_DETAILS_006: Navigate to the reviews section from the details page', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Open the Rating & Reviews section from the details page, by tab when present and by scrolling otherwise',
      conditions: 'Reviews tab presence depends on whether the property has reviews',
      expectedBehavior: 'The ratings/reviews section heading becomes visible either way',
      uiComponent: 'B2B hotel funnel details — Rating & Reviews section',
    });

    const openedViaTab = await details.openReviewsSection();
    logger.info(
      openedViaTab
        ? '[HOTEL DETAILS] Opened reviews via the Rating & Reviews tab'
        : '[HOTEL DETAILS] No reviews tab — scrolled to the reviews section'
    );

    expect(await details.isReviewsSectionVisible()).toBe(true);
  });

  test('TC_HOTEL_DETAILS_004: Select a room option on the details page', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Click Select on the first room and verify the booking flow continues with a Book Now call to action',
      conditions:
        'Some properties only expose Book Now — the legacy test skipped itself in that case; runs last because Select navigates to the review page',
      expectedBehavior:
        'Select is clicked when present and Book Now becomes visible; absence of either is logged, not failed',
      uiComponent: 'B2B hotel funnel details — room list Select / Book Now',
    });

    await page.waitForLoadState('networkidle');

    const selectButtonCount = await details.countSelectRoomButtons();
    logger.info(`[HOTEL DETAILS] Select buttons found: ${selectButtonCount}`);

    if (selectButtonCount > 0) {
      await details.clickFirstSelectRoom();
      await page.waitForLoadState('networkidle');

      const bookNowVisible = await details.isBookNowVisible();
      if (!bookNowVisible) {
        // TODO(harden): legacy swallowed this with .catch() and only logged
        logger.info(
          '[HOTEL DETAILS] Book Now button may not appear immediately after selection'
        );
      }
    } else {
      // TODO(harden): legacy passed with zero assertions when no Select button existed
      logger.info('[HOTEL DETAILS] No Select buttons found, skipping room selection test');
    }
  });
});
