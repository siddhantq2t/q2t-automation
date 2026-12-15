/**
 * TC_FUNNEL_INT_LISTING_* — MyBiz INT listing sticky search bar (hard-fail suite).
 *
 * Same 3 checks also run soft-fail inside mybiz-int-funnel.sanity (INT_LISTING_CHECKS, default ON).
 * This suite hard-fails (expect / throw) when UI contract breaks — useful for isolated debug.
 *
 * Cases (from listing screenshot):
 * 1) Modify Search button visible + enabled
 * 2) BOOKING FOR disabled / non-editable
 * 3) PASSENGERS & CLASS disabled / non-editable
 */

import { test, expect, BrowserContext, Page } from '@playwright/test';
import { reachFlightListing } from '../../../src/utils/flight-journey';
import { FlightFunnelListingPage } from '../../../src/pages/flight-funnel-listing.page';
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

test.describe.serial('MyBiz INT Flight Listing — Search Bar Contract', () => {
  test.describe.configure({ retries: 0 });
  test.setTimeout(TEST_TIMEOUT_MS);

  let context: BrowserContext;
  let page: Page;
  let funnelListing: FlightFunnelListingPage;
  const failedTestInfos: import('@playwright/test').TestInfo[] = [];

  test.beforeAll(async ({ browser }, testInfo) => {
    testInfo.setTimeout(TEST_TIMEOUT_MS);

    ({ context, page } = await openSerialContextWithVideo(browser, testInfo, config.baseUrl));
    await installProdSubmitNetworkGuard(page);

    const journey = await reachFlightListing(page, testInfo);
    for (const note of journey.notes) {
      testInfo.annotations.push({ type: 'travel-info-api', description: note });
    }
    funnelListing = journey.funnelListing;
  });

  test.afterAll(async () => {
    await closeSerialContextAndAttachVideo(context, page, failedTestInfos, 'INT LISTING');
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
    logger.error('[INT LISTING] TEST FAILED');
    logger.error(`[INT LISTING] Error: ${errorMessage}`);
    logger.error(`[INT LISTING] URL: ${currentUrl}`);
    logger.error('='.repeat(60));

    await attachFailureScreenshot(page, testInfo, 'INT LISTING');

    if (currentUrl.includes('/funnel/flights/')) {
      saveFunnelResumeState({
        url: currentUrl,
        step: currentUrl.includes('/review') ? 'review' : 'listing',
      });
    }

    if (process.env.PAUSE_ON_FAILURE === 'true' && page) {
      // eslint-disable-next-line no-console
      console.log(
        '\n⏸️  INT listing contract test failed — browser frozen. Resume when done.\n'
      );
      await page.pause();
    }
  });

  test('TC_FUNNEL_INT_LISTING_001: Modify Search button is visible and enabled', async () => {
    addTestMetadata(test.info(), {
      purpose: 'Verify Modify Search CTA is present on MyBiz INT listing sticky bar',
      conditions: `User ${config.testUser.username}; on /funnel/flights/listing`,
      expectedBehavior: 'Modify Search button visible and enabled',
      businessRule: 'Listing allows modify search; Booking For / Pax are locked',
      uiComponent: 'B2B flight listing sticky search bar',
    });

    await funnelListing.assertModifySearchVisibleAndEnabled();
    await expect(page.getByRole('button', { name: /^Modify Search$/i }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^Modify Search$/i }).first()).toBeEnabled();
  });

  test('TC_FUNNEL_INT_LISTING_002: Booking For selection is disabled on listing', async () => {
    addTestMetadata(test.info(), {
      purpose: 'Verify BOOKING FOR is non-editable on MyBiz INT listing',
      conditions: `User ${config.testUser.username}; on /funnel/flights/listing`,
      expectedBehavior: 'BOOKING FOR label visible; field has no interactive controls',
      businessRule: 'Traveller/booking-for locked on listing — change only via Modify Search flow if allowed',
      uiComponent: 'B2B flight listing sticky search bar — BOOKING FOR',
    });

    await expect(page.getByText(/^BOOKING FOR$/i).first()).toBeVisible({ timeout: 15000 });
    await funnelListing.assertBookingForDisabled();
  });

  test('TC_FUNNEL_INT_LISTING_003: Passengers & Class selection is disabled on listing', async () => {
    addTestMetadata(test.info(), {
      purpose: 'Verify PASSENGERS & CLASS is non-editable on MyBiz INT listing',
      conditions: `User ${config.testUser.username}; on /funnel/flights/listing`,
      expectedBehavior: 'PASSENGERS & CLASS label visible; field has no interactive controls',
      businessRule: 'Pax/class locked on listing sticky bar',
      uiComponent: 'B2B flight listing sticky search bar — PASSENGERS & CLASS',
    });

    await expect(page.getByText(/^PASSENGERS\s*&\s*CLASS$/i).first()).toBeVisible({
      timeout: 15000,
    });
    await funnelListing.assertPassengersAndClassDisabled();
  });
});
