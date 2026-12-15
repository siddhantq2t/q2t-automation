/**
 * Flights Int Personal (Mybiz) — Personal Travel international (bookingType=PERSONAL)
 *
 * Login → Personal Travel → Start booking → INTERNATIONAL →
 * CCU→DAC ONE WAY → MyBiz funnel listing → traveller →
 * PROCEED TO PAY → payment peek ~2s → close (do not pay).
 *
 * Inventory: +6 months departure, IndiGo/6E under ₹15k.
 */

import { test, expect } from '@playwright/test';
import { DashboardPage } from '../../../src/pages/dashboard.page';
import { PersonalTravelFlightPage } from '../../../src/pages/personal-travel-flight.page';
import { FlightFunnelListingPage } from '../../../src/pages/flight-funnel-listing.page';
import { ensureLoggedIn } from '../../../src/utils/auth-helper';
import { installProdSubmitNetworkGuard } from '../../../src/utils/prod-submit-guard';
import { addTestMetadata } from '../../../src/utils/test-helpers';
import { FUNNEL_PERSONAL_INT_FLIGHT } from '../../../src/config/funnel-test-data';
import config from '../../../src/config/env.config';
import logger from '../../../src/utils/logger';
import { TEST_TIMEOUT_MS } from '../../../src/config/test-timeout';
import { T } from '../../../src/config/timeouts';

const DATA = FUNNEL_PERSONAL_INT_FLIGHT;

test.describe.serial('Flights Int Personal (Mybiz)', () => {
  test.describe.configure({ retries: 0 });
  test.setTimeout(TEST_TIMEOUT_MS);

  test.afterEach(async ({ page }, testInfo) => {
    if (testInfo.status === testInfo.expectedStatus) {
      return;
    }
    logger.error('='.repeat(60));
    logger.error('[PERSONAL INT FLIGHT] TEST FAILED — browser session preserved');
    logger.error(`[PERSONAL INT FLIGHT] Error: ${testInfo.error?.message ?? 'Unknown'}`);
    logger.error(`[PERSONAL INT FLIGHT] URL: ${page.url()}`);
    logger.error('='.repeat(60));
    if (process.env.PAUSE_ON_FAILURE === 'true') {
      // eslint-disable-next-line no-console
      console.log('\n⏸️  Personal INT flight failed — Resume when done.\n');
      await page.pause();
    }
  });

  test('TC_PERSONAL_INT_FLIGHT_001: Personal Travel → INT CCU-DAC → listing → traveller → PROCEED TO PAY → payment peek', async ({
    page,
  }, testInfo) => {
    await installProdSubmitNetworkGuard(page);

    addTestMetadata(testInfo, {
      purpose:
        'Personal Travel international flight: search → listing → traveller → PROCEED TO PAY → payment peek',
      conditions: `User ${config.testUser.username}; ${DATA.route.from.code}→${DATA.route.to.code}; bookingType=PERSONAL`,
      expectedBehavior:
        'Click PROCEED TO PAY, payment page visible ~2s, then close (do not pay)',
      businessRule:
        'Personal Travel uses bookingType=PERSONAL and ends at pay peek — not ADD TO ITINERARY / requisition submit',
      apiEndpoint: 'MMT Personal Travel + /funnel/flights/*',
      uiComponent: 'Personal Travel Flights widget, B2B listing/review',
    });

    const dashboardPage = new DashboardPage(page);
    const personalFlight = new PersonalTravelFlightPage(page);
    const funnelListing = new FlightFunnelListingPage(page);

    await test.step('Step 1: Login + dashboard', async () => {
      const loggedIn = await ensureLoggedIn(page);
      expect(loggedIn).toBe(true);
      await dashboardPage.navigate();
      await dashboardPage.waitForDashboardLoad();
      logger.info('[PERSONAL INT FLIGHT] Step 1 OK');
    });

    await test.step('Step 2: Personal Travel → Flights → Start booking → INT ONE WAY', async () => {
      await personalFlight.openFlightBookingWidget();
      await personalFlight.selectInternationalOneWay();
    });

    await test.step('Step 3: CCU → DAC + departure (+6mo) + SEARCH', async () => {
      await personalFlight.fillRoute();
      await personalFlight.selectDepartureMonthsAhead(DATA.monthsAhead);
      await personalFlight.searchFlights();
      await personalFlight.waitForPersonalListing();
      expect(page.url()).toContain(DATA.listingUrlMustInclude);
    });

    await test.step('Step 4: Listing → IndiGo/6E PROCEED → review', async () => {
      await funnelListing.waitForListingPage(T.slow);
      // Always IndiGo/6E (UAT + prod) — same as official FUNNEL_INT_PROD listing
      await funnelListing.selectIndigoFlightUnderMaxPrice(DATA.listing.maxPriceInr);
      await funnelListing.waitForReviewPage(T.slow);
      logger.info(`[PERSONAL INT FLIGHT] Review: ${page.url()}`);
    });

    await test.step('Step 5: Traveller → Skip seats → PROCEED TO PAY → payment peek 2s → close', async () => {
      await funnelListing.ensureTravellerFormExpanded();
      await funnelListing.completeTravellerSkipSeatsUntilProceedToPay({
        firstName: DATA.traveller.firstName,
        lastName: DATA.traveller.lastName,
      });
      logger.info('[PERSONAL INT FLIGHT] Step 5 OK — payment peeked + closed');
    });
  });
});
