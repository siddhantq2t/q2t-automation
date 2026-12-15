/**
 * Hotel Dom Official — full E2E
 * Login → domestic requisition → Delhi → funnel hotels listing → details → review → submit
 *
 * Source: Corp-Q2T-UI (HotelWidget, HotelSection),
 * Corp-Q2T-CBackend (SaveWidgetDataProcessor.prepareAccommodationRedirectionURL),
 * B2B-Shopfront hotel-funnel-ui + B2B-Hotels-CBackend
 */

import { test, expect } from '@playwright/test';
import { DashboardPage } from '../../../src/pages/dashboard.page';
import { CreateRequestPage } from '../../../src/pages/create-request.page';
import { HotelWidgetPage } from '../../../src/pages/hotel-widget.page';
import { HotelFunnelListingPage } from '../../../src/pages/hotel-funnel-listing.page';
import { ensureLoggedIn } from '../../../src/utils/auth-helper';
import config from '../../../src/config/env.config';
import logger from '../../../src/utils/logger';
import { addTestMetadata } from '../../../src/utils/test-helpers';
import {
  isMmtDomHotelFunnelRedirect,
  searchAndReachMyBizHotelListing,
} from '../../../src/utils/funnel-helpers';
import { saveFunnelResumeState } from '../../../src/utils/funnel-resume';
import { API_ENDPOINTS } from '../../../src/config/constants';
import {
  FUNNEL_DOM_HOTEL_SANITY,
  FUNNEL_DOM_HOTEL_REDIRECT_RULES,
} from '../../../src/config/funnel-test-data';
import { clearAuthStateFileIfFreshSession, isFreshSessionRequested } from '../../../src/utils/fresh-session';
import { waitForRequisitionApi } from '../../../src/utils/api-waits';
import { installProdSubmitNetworkGuard, stopAfterProceedForReviewOnProduction, assertProductionSubmitBlocked } from '../../../src/utils/prod-submit-guard';
import { buildTravelFormPlan } from '../../../src/utils/travel-info-form';
import { getHotelTripRangeIso } from '../../../src/utils/date-helpers';
import type { TravelInfoResponse } from '../../../src/models/requisition.models';
import { TEST_TIMEOUT_MS } from '../../../src/config/test-timeout';
import { T } from '../../../src/config/timeouts';

const { city: HOTEL_CITY } = FUNNEL_DOM_HOTEL_SANITY;

type SaveRequisitionBody = {
  data?: {
    rdbSection?: Record<string, unknown> & { accommodation?: string };
  };
};

test.describe('Hotel Dom Official', () => {
  test.describe.configure({ retries: 0 });
  test.setTimeout(TEST_TIMEOUT_MS);

  test.beforeAll(() => {
    clearAuthStateFileIfFreshSession();
  });

  test.beforeEach(async ({ context }) => {
    if (isFreshSessionRequested()) {
      await context.clearCookies();
      logger.info('[FRESH SESSION] Cleared cookies — will login with .env.uat credentials');
    }
  });

  test.afterEach(async ({ page }, testInfo) => {
    if (testInfo.status === testInfo.expectedStatus) {
      return;
    }

    const errorMessage = testInfo.error?.message ?? 'Unknown failure';
    const currentUrl = page.url();

    logger.error('='.repeat(60));
    logger.error('[HOTEL FUNNEL DEBUG] TEST FAILED — browser session preserved');
    logger.error(`[HOTEL FUNNEL DEBUG] Error: ${errorMessage}`);
    logger.error(`[HOTEL FUNNEL DEBUG] URL at failure: ${currentUrl}`);
    logger.error('='.repeat(60));

    if (currentUrl.includes('/funnel/hotels/')) {
      saveFunnelResumeState({
        url: currentUrl,
        step: currentUrl.includes('/review') ? 'review' : currentUrl.includes('/details') ? 'details' : 'listing',
      });
    }

    if (process.env.PAUSE_ON_FAILURE === 'true') {
      // eslint-disable-next-line no-console
      console.log(
        '\n⏸️  Hotel funnel test failed — browser frozen. Fix in browser or tell the agent, then Resume.\n'
      );
      await page.pause();
    }
  });

  test('TC_FUNNEL_DOM_HOTEL_E2E: Login → hotel listing → complete booking → submit request', async ({
    page,
  }, testInfo) => {
    // Abort /requisition/submit if ENV or host is production (live booking / money loss)
    await installProdSubmitNetworkGuard(page);

    addTestMetadata(testInfo, {
      purpose:
        'Full DOM hotel funnel: requisition → MyBiz hotels listing → select hotel → review → complete booking → submit',
      conditions: `User ${config.testUser.username}; Delhi; accommodation.selectNeeded=true`,
      expectedBehavior:
        'Single browser session through listing, details, review, Q2T return, and requestDetails after submit',
      businessRule: 'Domestic official bookings use MyBiz hotel funnel (/funnel/hotels/*)',
      apiEndpoint:
        'POST /requisition/save, /funnel/hotels/* APIs, GET /requisition/reviewForm, POST /requisition/submit',
      uiComponent: 'HotelWidget, B2B hotel funnel, HotelSection, SendForApproval',
    });

    const dashboardPage = new DashboardPage(page);
    const createRequestPage = new CreateRequestPage(page);
    const hotelWidget = new HotelWidgetPage(page);
    const hotelFunnel = new HotelFunnelListingPage(page);
    /** Set in Step 3: mybiz_listing | non_availability */
    let hotelPostSearch: 'mybiz_listing' | 'non_availability' | null = null;
    /** Set in Step 4 when Exclude Out of Policy yields zero in-policy hotels */
    let stoppedNoInPolicyHotels = false;

    await test.step('Step 1: Login and open dashboard', async () => {
      const loggedIn = await ensureLoggedIn(page);
      expect(loggedIn).toBe(true);

      await dashboardPage.navigate();
      await dashboardPage.waitForDashboardLoad();
      expect(await dashboardPage.isOnDashboard()).toBe(true);
      logger.info('[HOTEL FUNNEL] Step 1: Login + Home UI OK');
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
        logger.info(`[HOTEL FUNNEL] travelInfo: ${note}`);
      }

      const trip = getHotelTripRangeIso({
        monthsAhead: FUNNEL_DOM_HOTEL_SANITY.createRequest.tripStartMonthsAhead,
        windowDays: FUNNEL_DOM_HOTEL_SANITY.createRequest.tripWindowDays,
      });
      const dateSkipReason = await createRequestPage.configureTripDatesFromTravelInfo(
        formPlan.requiresTripDates,
        trip.startIso,
        trip.endIso
      );
      if (dateSkipReason) {
        testInfo.annotations.push({
          type: 'travel-info-api',
          description: `createRequest trip DateSelect skipped: ${dateSkipReason} — hotel widget still uses +${FUNNEL_DOM_HOTEL_SANITY.hotelStay.monthsAhead} months`,
        });
        logger.info(
          `[HOTEL FUNNEL] No createRequest trip range (${dateSkipReason}). ` +
            `Hotel stay will still pick +${FUNNEL_DOM_HOTEL_SANITY.hotelStay.monthsAhead} months independently.`
        );
      } else {
        logger.info(
          `[HOTEL FUNNEL] Trip range set +${FUNNEL_DOM_HOTEL_SANITY.createRequest.tripStartMonthsAhead}mo: ${trip.startIso} → ${trip.endIso}`
        );
      }

      await createRequestPage.clickCreateItineraryAndReachAddServices();
      logger.info('[HOTEL FUNNEL] Step 2: Domestic Create Itinerary + Add Services OK');
    });

    await test.step('Step 3: Accommodation widget Delhi → MyBiz hotel listing redirect', async () => {
      await createRequestPage.clickAddService('Accommodation');
      await hotelWidget.waitForWidgetVisible();
      await hotelWidget.fillSearchCriteria(HOTEL_CITY.search); // dynamic future dates + SET TIME defaults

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
            logger.warn('[HOTEL FUNNEL] Save response body cleared by redirect');
          }
        }
      };
      page.on('response', onSaveResponse);

      const searchHotelOnce = async (): Promise<void> => {
        const saveResponsePromise = page.waitForResponse(
          (res) =>
            res.url().includes(API_ENDPOINTS.SAVE_REQUISITION) && res.request().method() === 'POST',
          { timeout: T.page }
        );
        await hotelWidget.clickSearchAccommodation();
        await hotelWidget.waitForRedirectLoader();
        const saveResponse = await saveResponsePromise;
        expect(saveResponse.status()).toBe(200);

        const rdbSection = saveBody?.data?.rdbSection;
        if (rdbSection && isMmtDomHotelFunnelRedirect(rdbSection)) {
          logger.info('[HOTEL FUNNEL] Step 3: accommodation funnel URL confirmed in save API');
        } else if (rdbSection?.accommodation) {
          logger.info(`[HOTEL FUNNEL] Step 3: save accommodation URL: ${rdbSection.accommodation}`);
        } else {
          logger.info('[HOTEL FUNNEL] Step 3: save body unavailable — asserting redirect from URL');
        }
      };

      const hotelFlow = await searchAndReachMyBizHotelListing(page, testInfo, searchHotelOnce, {
        isHotelSelectionPending: () => createRequestPage.isHotelSelectionPending(),
        openSelectHotelWidget: () => createRequestPage.clickSelectHotel(),
        listingTimeoutMs: FUNNEL_DOM_HOTEL_REDIRECT_RULES.listingRedirect.waitMs,
        maxAttempts: FUNNEL_DOM_HOTEL_REDIRECT_RULES.listingRedirect.maxSearchAttempts,
      });
      hotelPostSearch = hotelFlow;

      page.off('response', onSaveResponse);

      if (hotelFlow === 'non_availability') {
        logger.info(
          `[HOTEL FUNNEL] NON_AVAILABILITY_FLOW — no MyBiz listing; Accommodation on createRequest: ${page.url()}`
        );
        testInfo.annotations.push({
          type: 'outcome',
          description:
            'Redirected to NON_AVAILABILITY_FLOW (createRequest Accommodation details + Proceed for review)',
        });
        return;
      }

      logger.info(`[HOTEL FUNNEL] Redirected to listing: ${page.url()}`);
    });

    await test.step('Step 4: Hotel listing → details → review → complete booking', async () => {
      if (hotelPostSearch === 'non_availability') {
        testInfo.annotations.push({
          type: 'step-skip',
          description: 'Step 4 skipped — NON_AVAILABILITY_FLOW (no funnel listing/details/review)',
        });
        logger.info('[HOTEL FUNNEL] Step 4 skipped — NON_AVAILABILITY_FLOW');
        return;
      }

      if (process.env.FUNNEL_DYNAMIC === 'true') {
        hotelFunnel.enableDynamicSessionLogging();
      }

      await hotelFunnel.waitForListingPage(T.slow);
      const listingOutcome = await hotelFunnel.selectHotelThroughReviewReady();
      if (listingOutcome === 'no_in_policy_hotels') {
        stoppedNoInPolicyHotels = true;
        testInfo.annotations.push({
          type: 'hotel-flow',
          description:
            'NO_IN_POLICY_HOTELS — Exclude Out of Policy Hotels applied; no in-policy inventory; stopped at listing',
        });
        logger.info(
          '[HOTEL FUNNEL] Step 4 stop — no in-policy hotels after Exclude Out of Policy (no details/booking)'
        );
        return;
      }

      if (process.env.STOP_AT_REVIEW_PAGE === 'true') {
        await page.pause();
        return;
      }

      await hotelFunnel.completeTravellerAndCompleteBooking();
      logger.info('[HOTEL FUNNEL] Step 4: Hotel added to itinerary via ADD TO ITINERARY');
    });

    await test.step('Step 5: Q2T proceed for review → submit request', async () => {
      if (stoppedNoInPolicyHotels) {
        logger.info('[HOTEL FUNNEL] Step 5 skipped — stopped at listing (no in-policy hotels)');
        return;
      }

      await page.waitForURL(/\/(createRequest|requestDetails)/, { timeout: T.slow });

      if (page.url().includes('/requestDetails')) {
        expect(page.url()).toMatch(/\/requestDetails/);
        return;
      }

      if (hotelPostSearch === 'non_availability') {
        logger.info('[HOTEL FUNNEL] Step 5 via NON_AVAILABILITY_FLOW — Proceed for review');
      } else {
        await createRequestPage.waitForHotelAddedToItinerary();
        if (page.url().includes('/requestDetails')) {
          return;
        }
      }

      await createRequestPage.clickProceedForReview();

      // Production (ENV=production / *.quest2travel.in): Proceed for review is LAST step.
      // Wait 2s then stop — never Submit Request (real money / live booking).
      if (await stopAfterProceedForReviewOnProduction(page)) {
        testInfo.annotations.push({
          type: 'prod-stop',
          description: 'Stopped after Proceed for review (no Submit on production)',
        });
        return;
      }

      // Belt: if somehow still on prod path, throw before Submit click
      assertProductionSubmitBlocked('Submit Request', page.url());

      await createRequestPage.submitRequestAndWaitForConfirmation(T.slow);
      expect(page.url()).toMatch(/\/requestDetails/);
      logger.info('[HOTEL FUNNEL] Step 5: Request submitted — full DOM hotel funnel E2E complete');
    });
  });
});
