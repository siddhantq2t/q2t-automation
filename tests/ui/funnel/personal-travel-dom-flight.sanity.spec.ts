/**
 * Flights Dom Personal (Q2T) (RT) — Personal Travel domestic round-trip
 *
 * Login → Personal Travel → Start booking → DOMESTIC ROUND TRIP →
 * CCU→BLR → departure/return (+6mo / +2n dynamic) → 1 adult → SEARCH →
 * lob `/flight/search` → VIEW FARES/SELECT ×2 → TEST TEST → COMPLETE BOOKING → payment peek.
 */

import { test, expect } from '@playwright/test';
import { DashboardPage } from '../../../src/pages/dashboard.page';
import { PersonalTravelFlightPage } from '../../../src/pages/personal-travel-flight.page';
import { FlightFunnelListingPage } from '../../../src/pages/flight-funnel-listing.page';
import { ensureLoggedIn } from '../../../src/utils/auth-helper';
import { installProdSubmitNetworkGuard } from '../../../src/utils/prod-submit-guard';
import { addTestMetadata } from '../../../src/utils/test-helpers';
import { FUNNEL_PERSONAL_DOM_FLIGHT } from '../../../src/config/funnel-test-data';
import config from '../../../src/config/env.config';
import logger from '../../../src/utils/logger';
import { TEST_TIMEOUT_MS } from '../../../src/config/test-timeout';
import { T } from '../../../src/config/timeouts';

const DATA = FUNNEL_PERSONAL_DOM_FLIGHT;

test.describe.serial('Flights Dom Personal (Q2T) (RT)', () => {
  test.describe.configure({ retries: 0 });
  test.setTimeout(TEST_TIMEOUT_MS);

  test.afterEach(async ({ page }, testInfo) => {
    if (testInfo.status === testInfo.expectedStatus) {
      return;
    }
    logger.error('='.repeat(60));
    logger.error('[PERSONAL DOM FLIGHT] TEST FAILED — browser session preserved');
    logger.error(`[PERSONAL DOM FLIGHT] Error: ${testInfo.error?.message ?? 'Unknown'}`);
    logger.error(`[PERSONAL DOM FLIGHT] URL: ${page.url()}`);
    logger.error('='.repeat(60));
    if (process.env.PAUSE_ON_FAILURE === 'true') {
      // eslint-disable-next-line no-console
      console.log('\n⏸️  Personal DOM flight failed — Resume when done.\n');
      await page.pause();
    }
  });

  test('TC_PERSONAL_DOM_FLIGHT_001: Personal Travel → DOM RT CCU-BLR → listing → COMPLETE BOOKING → payment peek', async ({
    page,
  }, testInfo) => {
    await installProdSubmitNetworkGuard(page);

    addTestMetadata(testInfo, {
      purpose:
        'Personal Travel domestic round-trip: search → listing SELECT ×2 → review → COMPLETE BOOKING → payment peek',
      conditions: `User ${config.testUser.username}; ${DATA.route.from.code}→${DATA.route.to.code} RT; 1 adult; bookingType=PERSONAL`,
      expectedBehavior:
        'Click COMPLETE BOOKING, payment page visible ~2s, then close (do not pay)',
      businessRule:
        'Personal DOM RT, single adult TEST TEST; dates = +monthsAhead / +tripNights; prefer IndiGo/6E',
      apiEndpoint: 'Personal Travel → lob /flight/search (Q2T Dom surface)',
      uiComponent: 'Personal Travel Flights widget, lob listing/review',
    });

    const dashboardPage = new DashboardPage(page);
    const personalFlight = new PersonalTravelFlightPage(page);
    const funnelListing = new FlightFunnelListingPage(page);

    await test.step('Step 1: Login + dashboard', async () => {
      const loggedIn = await ensureLoggedIn(page);
      expect(loggedIn).toBe(true);
      await dashboardPage.navigate();
      await dashboardPage.waitForDashboardLoad();
      logger.info('[PERSONAL DOM FLIGHT] Step 1 OK');
    });

    await test.step('Step 2: Personal Travel → Start booking → DOM ROUND TRIP', async () => {
      await personalFlight.openFlightBookingWidget();
      await personalFlight.selectDomesticRoundTrip();
    });

    await test.step('Step 3: CCU → BLR + RT dates (+6mo) + 1 adult + SEARCH', async () => {
      await personalFlight.fillDomesticRoute();
      await personalFlight.selectRoundTripMonthsAhead(DATA.monthsAhead, DATA.tripNights);
      // Default search is 1 adult — ensure APPLY path matches codegen (no multipax)
      await personalFlight.setAdultTravellers(1);
      await personalFlight.searchFlights();
      await personalFlight.waitForPersonalListing();
      expect(page.url()).toMatch(DATA.listingUrlMustMatch);
    });

    await test.step('Step 4: Lob listing → IndiGo/6E each leg (RT) → CONTINUE', async () => {
      // DOM personal uses lob /flight/search — not funnel listing waits
      await funnelListing.waitForPersonalDomListingPage(T.slow);
      await funnelListing.selectPersonalDomRoundTripFlights(DATA.listing.maxPriceInr);
      await funnelListing.waitForPersonalDomReviewPage(T.slow);
      logger.info(`[PERSONAL DOM FLIGHT] Review: ${page.url()}`);
    });

    await test.step('Step 5: Traveller → COMPLETE BOOKING → payment peek 2s → close', async () => {
      // Do not ensureTravellerFormExpanded first — lob page shows FLIGHT SUMMARY;
      // must scroll + pick passenger before form expands.
      await funnelListing.completePersonalDomUntilCompleteBookingReady({
        firstName: DATA.traveller.firstName,
        lastName: DATA.traveller.lastName,
        travellerButtonName: DATA.travellerButtonName,
        travellerLabelPattern: DATA.travellerLabelPattern,
      });
      logger.info('[PERSONAL DOM FLIGHT] Step 5 OK — payment peeked + closed');
    });
  });
});
