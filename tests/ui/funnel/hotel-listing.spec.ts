/**
 * @deprecated Prefer `hotel-dom-funnel-pages.sanity.spec.ts` (Hotel Dom Funnel Pages).
 * Kept for direct file runs; removed from dashboard catalog.
 *
 * TC_HOTEL_LISTING_* — B2B MyBiz hotel listing: filter rail and infinite scroll.
 *
 * Ported from fb_hotels_automation tests/searchPageTest.spec.ts ("Apply Hotel Filters",
 * "Scroll and Load More Hotels"). Each legacy test re-ran the whole 3-5 minute login →
 * requisition → Search Accommodation journey; here reachHotelListing() runs once in
 * beforeAll and both tests share the page inside a serial block.
 *
 * Ported faithfully: the legacy tolerance is preserved verbatim (filters are org/inventory
 * dependent, so every filter interaction logs and continues). Spots to tighten later are
 * marked // TODO(harden):
 */

import { test, expect, BrowserContext, Page } from '@playwright/test';
import { reachHotelListing } from '../../../src/utils/hotel-journey';
import {
  createHotelListingFilterLocators,
  HotelListingFilterLocators,
} from '../../../src/config/funnel-locators';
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

/** tsconfig lib is ES2020 with no `dom`, so browser globals only type-check as string expressions */
const SCROLL_TO_BOTTOM = 'window.scrollTo(0, document.body.scrollHeight)';
const SCROLL_TO_TOP = 'window.scrollTo(0, 0)';

test.describe.serial('B2B Hotel Listing Filters and Scroll', () => {
  test.describe.configure({ retries: 0 });
  test.setTimeout(TEST_TIMEOUT_MS);

  let context: BrowserContext;
  let page: Page;
  let listing: HotelListingFilterLocators;
  const failedTestInfos: import('@playwright/test').TestInfo[] = [];

  test.beforeAll(async ({ browser }, testInfo) => {
    // describe-level test.setTimeout() does not apply to hooks, and the journey to the listing
    // page takes well over the config's 60s default
    testInfo.setTimeout(TEST_TIMEOUT_MS);

    ({ context, page } = await openSerialContextWithVideo(browser, testInfo, config.baseUrl));
    await installProdSubmitNetworkGuard(page);

    const journey = await reachHotelListing(page, testInfo, {
      dynamicLogging: process.env.FUNNEL_DYNAMIC === 'true',
    });
    for (const note of journey.notes) {
      testInfo.annotations.push({ type: 'travel-info-api', description: note });
    }

    listing = createHotelListingFilterLocators(page);
  });

  test.afterAll(async () => {
    await closeSerialContextAndAttachVideo(context, page, failedTestInfos, 'HOTEL LISTING');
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
    logger.error('[HOTEL LISTING DEBUG] TEST FAILED — browser session preserved');
    logger.error(`[HOTEL LISTING DEBUG] Error: ${errorMessage}`);
    logger.error(`[HOTEL LISTING DEBUG] URL at failure: ${currentUrl}`);
    logger.error('='.repeat(60));

    await attachFailureScreenshot(page, testInfo, 'HOTEL LISTING');

    if (currentUrl.includes('/funnel/hotels/')) {
      saveFunnelResumeState({
        url: currentUrl,
        step: currentUrl.includes('/review') ? 'review' : 'listing',
      });
    }

    if (process.env.PAUSE_ON_FAILURE === 'true') {
      // eslint-disable-next-line no-console
      console.log(
        '\n⏸️  Hotel listing test failed — browser frozen. Fix in browser or tell the agent, then Resume.\n'
      );
      await page.pause();
    }
  });

  /**
   * Legacy applyFilterIfVisible: probe, click, log — a missing or unclickable filter
   * never fails the test because the rail depends on org config and city inventory.
   */
  const applyFilterIfVisible = async (label: string): Promise<boolean> => {
    try {
      const filter = listing.filterByLabel(label);
      const isVisible = await filter
        .isVisible({ timeout: CONTENT.timeouts.optionalContentMs })
        .catch(() => false);
      if (!isVisible) {
        // TODO(harden): legacy logged the missing filter and passed — assert the rail instead
        logger.info(`[HOTEL LISTING] Filter not visible: ${label}`);
        return false;
      }
      await filter.waitFor({ state: 'visible' });
      await filter.click();
      logger.info(`[HOTEL LISTING] Applied filter: ${label}`);
      return true;
    } catch (error) {
      // TODO(harden): legacy swallowed every filter error — a click failure should fail the test
      logger.info(`[HOTEL LISTING] Error applying filter ${label}: ${error}`);
      return false;
    }
  };

  test('TC_HOTEL_LISTING_001: Apply hotel filters and verify results are displayed', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Apply GST Assured / Breakfast Included / Very Good: 3.5+ on the MyBiz hotel listing and confirm hotel results still render',
      conditions: `User ${config.testUser.username}; ${FUNNEL_DOM_HOTEL_SANITY.city.search} domestic requisition; filter rail is org/inventory dependent`,
      expectedBehavior:
        'Filters are applied when present; hotel result cards remain visible whether or not any filter applied',
      businessRule: 'Domestic official bookings use the MyBiz hotel funnel (/funnel/hotels/*)',
      uiComponent: 'B2B hotel funnel listing filter rail + result cards',
    });

    let filtersVisible = false;
    try {
      await listing.selectFiltersHeading.waitFor({
        state: 'visible',
        timeout: CONTENT.timeouts.contentVisibleMs,
      });
      filtersVisible = await listing.selectFiltersHeading.isVisible();
    } catch {
      // TODO(harden): legacy swallowed the timeout and skipped filtering — assert the rail exists
      logger.info(
        '[HOTEL LISTING] Filters section not visible or not loaded, skipping filter application'
      );
    }

    if (filtersVisible) {
      for (const label of CONTENT.listing.filterLabels) {
        await applyFilterIfVisible(label);
      }
      await page.waitForLoadState('networkidle');
    }

    // The legacy test's only real assertion: results render regardless of filters
    await expect(listing.hotelResultCards.first()).toBeVisible({
      timeout: CONTENT.timeouts.contentVisibleMs,
    });
    const filterCount = await listing.hotelResultCards.count();
    // TODO(harden): count > 0 does not prove the filters changed the result set
    expect(filterCount).toBeGreaterThan(0);
    logger.info(`[HOTEL LISTING] Hotel result nodes after filtering: ${filterCount}`);
  });

  test('TC_HOTEL_LISTING_002: Scroll the listing to load more hotels', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Scroll the MyBiz hotel listing to the bottom repeatedly and confirm more (or at least the same) hotels stay rendered',
      conditions: `Max ${CONTENT.listing.scroll.maxAttempts} scroll attempts; stops early when a scroll adds no new cards`,
      expectedBehavior:
        'Final card count >= initial count, first card still visible after scrolling down and back to top',
      uiComponent: 'B2B hotel funnel listing result cards',
    });

    await expect(listing.hotelResultCards.first()).toBeVisible({
      timeout: CONTENT.timeouts.contentVisibleMs,
    });

    const initialCount = await listing.hotelResultCards.count();
    logger.info(`[HOTEL LISTING] Initial hotel count: ${initialCount}`);
    expect(initialCount).toBeGreaterThan(0);

    const stopWhenUnchanged = CONTENT.listing.scroll.stopWhenCountUnchanged;
    let previousCount = initialCount;
    let scrollAttempts = 0;

    while (scrollAttempts < CONTENT.listing.scroll.maxAttempts) {
      await page.evaluate(SCROLL_TO_BOTTOM);
      await page.waitForLoadState('networkidle');

      const currentCount = await listing.hotelResultCards.count();
      logger.info(`[HOTEL LISTING] After scroll ${scrollAttempts + 1}, hotel count: ${currentCount}`);

      if (stopWhenUnchanged && currentCount === previousCount) {
        logger.info('[HOTEL LISTING] No new hotels loaded, stopping scroll');
        break;
      }

      previousCount = currentCount;
      scrollAttempts++;
      await page.waitForLoadState('networkidle');
    }

    const finalCount = await listing.hotelResultCards.count();
    logger.info(`[HOTEL LISTING] Final hotel count: ${finalCount}`);
    // TODO(harden): >= initial passes even when lazy loading is completely broken
    expect(finalCount).toBeGreaterThanOrEqual(initialCount);
    await expect(listing.hotelResultCards.first()).toBeVisible();

    await page.evaluate(SCROLL_TO_TOP);
    await page.waitForLoadState('networkidle');
    await expect(listing.hotelResultCards.first()).toBeVisible();
  });
});
