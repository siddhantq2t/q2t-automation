/**
 * Flights Dom Official (Q2T) — one-way E2E, stop before Submit
 *
 * Login → domestic requisition → CCU→BLR ONE WAY → lob `/flight/search` →
 * VIEW FARES → SELECT → CONTINUE → PROCEED WITHOUT SELECTION →
 * ADD TO ITINERARY → Proceed for review → STOP (never Submit).
 *
 * Not MyBiz `/funnel/flights/*` — same lob surface as Personal Dom RT.
 * Prod: network abort on POST /requisition/submit.
 */

import { test, expect } from '@playwright/test';
import { DashboardPage } from '../../../src/pages/dashboard.page';
import { CreateRequestPage } from '../../../src/pages/create-request.page';
import { FlightWidgetPage } from '../../../src/pages/flight-widget.page';
import { FlightFunnelListingPage } from '../../../src/pages/flight-funnel-listing.page';
import { ensureLoggedIn } from '../../../src/utils/auth-helper';
import config from '../../../src/config/env.config';
import logger from '../../../src/utils/logger';
import { addTestMetadata } from '../../../src/utils/test-helpers';
import { saveFunnelResumeState } from '../../../src/utils/funnel-resume';
import { API_ENDPOINTS } from '../../../src/config/constants';
import { FUNNEL_DOM_FLIGHT } from '../../../src/config/funnel-test-data';
import { clearAuthStateFileIfFreshSession, isFreshSessionRequested } from '../../../src/utils/fresh-session';
import { waitForRequisitionApi } from '../../../src/utils/api-waits';
import {
  installProdSubmitNetworkGuard,
  isProductionEnvironment,
  PROD_STOP_AFTER_PROCEED_MS,
} from '../../../src/utils/prod-submit-guard';
import { buildTravelFormPlan } from '../../../src/utils/travel-info-form';
import { toLocalIsoDate } from '../../../src/utils/date-helpers';
import type { TravelInfoResponse } from '../../../src/models/requisition.models';
import { TEST_TIMEOUT_MS } from '../../../src/config/test-timeout';
import { T } from '../../../src/config/timeouts';

const DATA = FUNNEL_DOM_FLIGHT;
const { from: FROM_AIRPORT, to: TO_AIRPORT } = DATA.route;

type SaveRequisitionBody = {
  data?: {
    rdbSection?: Record<string, unknown> & { air?: string };
  };
};

function addDays(days: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d;
}

function addMonths(months: number): Date {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return d;
}

function daysFromToday(date: Date): number {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(date);
  end.setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 86_400_000));
}

function resolveDomFlightDates(): {
  tripStart: Date;
  tripEnd: Date;
  flightDaysAhead: number;
  label: string;
} {
  const forceMonths =
    isProductionEnvironment() || process.env.FUNNEL_FORCE_MONTHS_AHEAD === 'true';
  if (forceMonths) {
    const tripStart = addMonths(DATA.monthsAhead);
    const tripEnd = addDays(daysFromToday(tripStart) + 1);
    return {
      tripStart,
      tripEnd,
      flightDaysAhead: daysFromToday(tripStart),
      label: `+${DATA.monthsAhead} months (DayPicker Next Month → gridcell)`,
    };
  }
  return {
    tripStart: addDays(DATA.createRequest.tripStartDaysAhead),
    tripEnd: addDays(DATA.createRequest.tripEndDaysAhead),
    flightDaysAhead: DATA.flightDaysAhead,
    label: `sanity +${DATA.flightDaysAhead} days`,
  };
}

test.describe('Flights Dom Official (Q2T)', () => {
  test.describe.configure({ retries: 0 });
  test.setTimeout(TEST_TIMEOUT_MS);

  test.beforeAll(() => {
    clearAuthStateFileIfFreshSession();
  });

  test.beforeEach(async ({ context }) => {
    if (isFreshSessionRequested()) {
      await context.clearCookies();
      logger.info('[FRESH SESSION] Cleared cookies — will login with .env credentials');
    }
  });

  test.afterEach(async ({ page }, testInfo) => {
    if (testInfo.status === testInfo.expectedStatus) {
      return;
    }

    const errorMessage = testInfo.error?.message ?? 'Unknown failure';
    const currentUrl = page.url();

    logger.error('='.repeat(60));
    logger.error('[Q2T DOM FLIGHT] TEST FAILED — browser session preserved');
    logger.error(`[Q2T DOM FLIGHT] Error: ${errorMessage}`);
    logger.error(`[Q2T DOM FLIGHT] URL at failure: ${currentUrl}`);
    logger.error('='.repeat(60));

    if (/\/flight\/search|\/funnel\/flights\//i.test(currentUrl)) {
      saveFunnelResumeState({
        url: currentUrl,
        step: /review|traveller|complete/i.test(currentUrl) ? 'review' : 'listing',
      });
    }

    if (process.env.PAUSE_ON_FAILURE === 'true') {
      // eslint-disable-next-line no-console
      console.log(
        '\n⏸️  Q2T Dom Official flight failed — browser frozen. Fix then Resume.\n'
      );
      await page.pause();
    }
  });

  test('TC_Q2T_DOM_FLIGHT_E2E: Login → OW CCU→BLR lob → Proceed for review (never Submit)', async ({
    page,
  }, testInfo) => {
    test.setTimeout(TEST_TIMEOUT_MS);
    await installProdSubmitNetworkGuard(page);

    addTestMetadata(testInfo, {
      purpose:
        'Official DOM one-way: requisition → lob /flight/search → select → ADD TO ITINERARY → Proceed for review only',
      conditions: `User ${config.testUser.username}; CCU→BLR ONE WAY; Q2T lob (not MyBiz funnel)`,
      expectedBehavior:
        'Ends after Proceed for review on every env; no POST /requisition/submit',
      businessRule:
        'Domestic official flights use Q2T lob /flight/search — MyBiz funnel is INT-only',
      apiEndpoint: 'POST /requisition/save → rdbSection.air → lob flight/search — submit blocked',
      uiComponent: 'FlightWidget, lob listing/review, Proceed for review',
    });

    const dashboardPage = new DashboardPage(page);
    const createRequestPage = new CreateRequestPage(page);
    const flightWidget = new FlightWidgetPage(page);
    const funnelListing = new FlightFunnelListingPage(page);
    let tripRangeWasSet = false;

    await test.step('Step 1: Login and open dashboard', async () => {
      const loggedIn = await ensureLoggedIn(page);
      expect(loggedIn).toBe(true);

      await dashboardPage.navigate();
      await dashboardPage.waitForDashboardLoad();
      expect(await dashboardPage.isOnDashboard()).toBe(true);
      logger.info('[Q2T DOM] Step 1: Login + Home UI OK');
    });

    await test.step('Step 2: Domestic requisition → Create Itinerary → Add Services', async () => {
      const overlayResult = await dashboardPage.clickStartTrip();
      for (const name of overlayResult.dismissed) {
        testInfo.annotations.push({
          type: 'overlay-dismissed',
          description: `Non-fatal overlay dismissed: ${name}`,
        });
      }

      const travelInfoPromise = waitForRequisitionApi(page, 'TRAVEL_INFO', { timeout: T.page });
      await page.waitForURL(/\/createRequest/, { timeout: T.page });
      await createRequestPage.verifyPageLoaded();

      const travelInfoResponse = await travelInfoPromise;
      expect(travelInfoResponse).not.toBeNull();
      const travelInfo = (await travelInfoResponse!.json()) as TravelInfoResponse;
      expect(travelInfo.status?.toLowerCase()).toBe('success');
      expect(travelInfo.data?.travelInfo?.travelGeography).toContain('D');

      const formPlan = buildTravelFormPlan(travelInfo.data!.travelInfo, {
        preferInternational: false,
      });
      const formNotes = await createRequestPage.configureFromTravelInfo(travelInfo, {
        preferInternational: false,
      });
      const uniqueNotes = [...new Set([...formPlan.notes, ...formNotes])];
      for (const note of uniqueNotes) {
        testInfo.annotations.push({ type: 'travel-info-api', description: note });
        logger.info(`[Q2T DOM] travelInfo: ${note}`);
      }

      const dates = resolveDomFlightDates();
      logger.info(
        `[Q2T DOM] Trip/flight dates: ${dates.label} (start=${toLocalIsoDate(dates.tripStart)})`
      );
      testInfo.annotations.push({ type: 'flight-dates', description: dates.label });

      const dateSkipReason = await createRequestPage.configureTripDatesFromTravelInfo(
        formPlan.requiresTripDates,
        toLocalIsoDate(dates.tripStart),
        toLocalIsoDate(dates.tripEnd)
      );
      tripRangeWasSet = dateSkipReason == null;
      if (dateSkipReason) {
        const msg = `dates skipped: ${dateSkipReason}`;
        testInfo.annotations.push({ type: 'travel-info-api', description: msg });
        logger.info(`[Q2T DOM] travelInfo: ${msg}`);
      }

      await createRequestPage.clickCreateItineraryAndReachAddServices();
      logger.info('[Q2T DOM] Step 2: Domestic Create Itinerary + Add Services OK');
    });

    await test.step('Step 3: Flight widget ONE WAY CCU→BLR → lob /flight/search', async () => {
      await createRequestPage.clickAddService('Flights');
      await flightWidget.waitForWidgetVisible();
      await flightWidget.selectOneWayTab();
      await flightWidget.selectAirport('from', FROM_AIRPORT.search, FROM_AIRPORT.code);
      await flightWidget.selectAirport('to', TO_AIRPORT.search, TO_AIRPORT.code);
      const dates = resolveDomFlightDates();
      await flightWidget.selectDepartureDateDaysFromToday(dates.flightDaysAhead, {
        tripRangeWasSet,
      });

      let saveBody = null as SaveRequisitionBody | null;
      const onSaveResponse = async (response: import('@playwright/test').Response) => {
        if (
          !saveBody &&
          response.url().includes(API_ENDPOINTS.SAVE_REQUISITION) &&
          response.request().method() === 'POST'
        ) {
          try {
            saveBody = (await response.json()) as SaveRequisitionBody;
          } catch {
            logger.warn('[Q2T DOM] Save response body cleared by redirect');
          }
        }
      };
      page.on('response', onSaveResponse);

      const saveResponsePromise = page.waitForResponse(
        (res) =>
          res.url().includes(API_ENDPOINTS.SAVE_REQUISITION) && res.request().method() === 'POST',
        { timeout: T.page }
      );
      const lobNavPromise = page.waitForURL(DATA.listingUrlMustMatch, { timeout: T.slow });

      await flightWidget.clickSearchFlights();
      const saveResponse = await saveResponsePromise;
      expect(saveResponse.status()).toBe(200);

      const airUrl = saveBody?.data?.rdbSection?.air;
      if (airUrl) {
        logger.info(`[Q2T DOM] Step 3: rdbSection.air → ${String(airUrl).slice(0, 120)}`);
        expect(String(airUrl)).toMatch(/\/flight\/search/i);
      } else {
        logger.info('[Q2T DOM] Step 3: save air URL unavailable — asserting lob from navigation');
      }

      await lobNavPromise;
      page.off('response', onSaveResponse);

      expect(page.url()).toMatch(DATA.listingUrlMustMatch);
      logger.info(`[Q2T DOM] Lob listing: ${page.url()}`);
    });

    await test.step('Step 4: Lob listing → SELECT → ADD TO ITINERARY → createRequest', async () => {
      if (process.env.FUNNEL_DYNAMIC === 'true') {
        funnelListing.enableDynamicSessionLogging();
      }

      await funnelListing.waitForPersonalDomListingPage(T.slow);

      if (process.env.STOP_AT_LISTING_PAGE === 'true') {
        logger.info(`[Q2T DOM GUIDE] Stopped at lob listing: ${page.url()}`);
        await page.pause();
        return;
      }

      await funnelListing.selectOfficialDomOneWayFlight(DATA.listing.maxPriceInr);

      if (process.env.STOP_AT_REVIEW_PAGE === 'true') {
        await funnelListing.pauseForManualGuideAtReview();
        return;
      }

      await funnelListing.completeOfficialDomUntilAddToItinerary();
      logger.info('[Q2T DOM] Step 4: Flight added — back on createRequest');
    });

    await test.step('Step 5: Proceed for review — STOP (never Submit)', async () => {
      if (process.env.STOP_AT_LISTING_PAGE === 'true' || process.env.STOP_AT_REVIEW_PAGE === 'true') {
        logger.info('[Q2T DOM] Step 5 skipped — early guide stop');
        return;
      }

      await page.waitForURL(/\/(createRequest|requestDetails)/, { timeout: T.slow });

      if (page.url().includes('/requestDetails')) {
        logger.warn(`[Q2T DOM] Already on requestDetails — ending (never Submit): ${page.url()}`);
        testInfo.annotations.push({
          type: 'q2t-dom-stop',
          description: 'Landed on requestDetails without Submit — ending',
        });
        return;
      }

      // Proceed visible → click immediately (no long ADD_SERVICES block). Review form ~2s. No Submit.
      await createRequestPage.waitForFlightAddedToItinerary(T.element);
      if (page.url().includes('/requestDetails')) {
        return;
      }

      await createRequestPage.clickProceedForReview();

      logger.warn(
        `[Q2T DOM] TERMINAL — review open. Peek ${PROD_STOP_AFTER_PROCEED_MS}ms then end. ` +
          `NO Submit. URL=${page.url()}`
      );
      await page.waitForTimeout(PROD_STOP_AFTER_PROCEED_MS);
      testInfo.annotations.push({
        type: 'q2t-dom-stop',
        description:
          'Stopped after Proceed for review — Submit never called (all envs; prod network guard armed)',
      });
      logger.info('[Q2T DOM] Step 5 complete — ends at Proceed for review');
    });
  });
});
