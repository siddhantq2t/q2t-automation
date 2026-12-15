/**
 * MyBiz INT Funnel Sanity (RT) — full E2E
 * Login once → INT requisition → CCU⇄DAC round-trip → listing (Combined View) → review → itinerary → submit
 *
 * Source: Corp-Q2T-UI (CreateRequest, AddServices, SendForApproval),
 * Corp-Q2T-CBackend (SaveWidgetDataProcessor, FunnelRedirectionController),
 * B2B-Flights-CBackend (listing/review/traveller-form/add-to-itinerary)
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
import {
  isMmtIntlFunnelRedirect,
  isLegacyAirRedirect,
  failIfOrganicIntlFunnel,
  searchAndReachMyBizListing,
  isOrganicIntlFunnelUrl,
} from '../../../src/utils/funnel-helpers';
import { saveFunnelResumeState } from '../../../src/utils/funnel-resume';
import { API_ENDPOINTS } from '../../../src/config/constants';
import {
  FUNNEL_INT_SANITY,
  FUNNEL_INT_PROD,
  FUNNEL_INT_RT_SANITY,
  FUNNEL_INT_REDIRECT_RULES,
} from '../../../src/config/funnel-test-data';
import { clearAuthStateFileIfFreshSession, isFreshSessionRequested } from '../../../src/utils/fresh-session';
import { waitForRequisitionApi } from '../../../src/utils/api-waits';
import {
  installProdSubmitNetworkGuard,
  stopAfterProceedForReviewOnProduction,
  assertProductionSubmitBlocked,
  isProductionEnvironment,
} from '../../../src/utils/prod-submit-guard';
import { buildTravelFormPlan } from '../../../src/utils/travel-info-form';
import { toLocalIsoDate } from '../../../src/utils/date-helpers';
import type { TravelInfoResponse } from '../../../src/models/requisition.models';
import { TEST_TIMEOUT_MS } from '../../../src/config/test-timeout';
import { T } from '../../../src/config/timeouts';

const { route: { from: FROM_AIRPORT, to: TO_AIRPORT } } = FUNNEL_INT_SANITY;

type SaveRequisitionBody = {
  data?: {
    rdbSection?: Record<string, unknown> & { redirectFormData?: { flowType?: string } };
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

/** Calendar days from today until date (for flight widget date picker). */
function daysFromToday(date: Date): number {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(date);
  end.setHours(0, 0, 0, 0);
  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 86_400_000));
}

/** RT: return = departure + tripNights. Prod ≥ +6 months; UAT uses FUNNEL_INT_SANITY offsets. */
function resolveIntRtFlightDates(): {
  tripStart: Date;
  tripEnd: Date;
  departure: Date;
  returnDate: Date;
  flightDaysAhead: number;
  label: string;
} {
  const nights = FUNNEL_INT_RT_SANITY.tripNights;
  if (isProductionEnvironment()) {
    const departure = addMonths(FUNNEL_INT_PROD.monthsAhead);
    const returnDate = addDays(daysFromToday(departure) + nights);
    const tripStart = departure;
    const tripEnd = returnDate;
    return {
      tripStart,
      tripEnd,
      departure,
      returnDate,
      flightDaysAhead: daysFromToday(departure),
      label: `production RT +${FUNNEL_INT_PROD.monthsAhead} months (+${nights}n return)`,
    };
  }
  const departure = addDays(FUNNEL_INT_SANITY.flightDaysAhead);
  const returnDate = addDays(FUNNEL_INT_SANITY.flightDaysAhead + nights);
  return {
    tripStart: addDays(FUNNEL_INT_SANITY.createRequest.tripStartDaysAhead),
    tripEnd: addDays(FUNNEL_INT_SANITY.createRequest.tripStartDaysAhead + nights),
    departure,
    returnDate,
    flightDaysAhead: FUNNEL_INT_SANITY.flightDaysAhead,
    label: `sanity RT +${FUNNEL_INT_SANITY.flightDaysAhead}d (+${nights}n return)`,
  };
}

test.describe('Flights Int Official (Mybiz) (RT)', () => {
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
    logger.error('[FUNNEL DEBUG] TEST FAILED — browser session preserved');
    logger.error(`[FUNNEL DEBUG] Error: ${errorMessage}`);
    logger.error(`[FUNNEL DEBUG] URL at failure: ${currentUrl}`);
    logger.error('='.repeat(60));

    if (isOrganicIntlFunnelUrl(currentUrl)) {
      await failIfOrganicIntlFunnel(page, testInfo).catch(() => null);
    } else if (currentUrl.includes('/funnel/flights/')) {
      saveFunnelResumeState({
        url: currentUrl,
        step: currentUrl.includes('/review') ? 'review' : 'listing',
      });
    }

    if (process.env.PAUSE_ON_FAILURE === 'true') {
      // eslint-disable-next-line no-console
      console.log(
        '\n⏸️  Test failed — browser frozen at failure URL. Fix in browser or tell the agent what to do, then click Resume.\n'
      );
      await page.pause();
    }
  });

  test('TC_FUNNEL_INT_RT_E2E: Login → RT listing (Combined View) → add flight → submit request', async ({
    page,
  }, testInfo) => {
    test.setTimeout(TEST_TIMEOUT_MS);
    // Abort /requisition/submit if ENV or host is production (live booking / money loss)
    await installProdSubmitNetworkGuard(page);

    addTestMetadata(testInfo, {
      purpose:
        'Full INT funnel: requisition → MyBiz listing → select flight → traveller form → add to itinerary → review → submit',
      conditions: `User ${config.testUser.username}; CCU→DAC; air.selectNeeded=true`,
      expectedBehavior:
        'Single browser session through listing, review, Q2T return, and requestDetails after submit',
      businessRule: 'International official bookings use MyBiz funnel (mmtAirRedirect), not legacy air URL',
      apiEndpoint:
        'POST /requisition/save, /funnel/flights/* APIs, GET /requisition/reviewForm, POST /requisition/submit',
      uiComponent:
        'FlightWidget, B2B funnel listing/review, AirSection, SendForApproval',
    });

    const dashboardPage = new DashboardPage(page);
    const createRequestPage = new CreateRequestPage(page);
    const flightWidget = new FlightWidgetPage(page);
    const funnelListing = new FlightFunnelListingPage(page);
    /** True when Trip Start/End was filled on createRequest (Add Services calendar constrained). */
    let tripRangeWasSet = false;

    await test.step('Step 1: Login and open dashboard', async () => {
      const loggedIn = await ensureLoggedIn(page);
      expect(loggedIn).toBe(true);

      await dashboardPage.navigate();
      await dashboardPage.waitForDashboardLoad();
      expect(await dashboardPage.isOnDashboard()).toBe(true);
      logger.info('[FUNNEL] Step 1: Login + Home UI OK');
    });

    await test.step('Step 2: International requisition → Create Itinerary → Add Services', async () => {
      const overlayResult = await dashboardPage.clickStartTrip();
      for (const name of overlayResult.dismissed) {
        testInfo.annotations.push({
          type: 'overlay-dismissed',
          description: `Non-fatal overlay dismissed before Work Travel: ${name}`,
        });
      }
      for (const name of overlayResult.failed) {
        testInfo.annotations.push({
          type: 'overlay-warning',
          description: `Overlay may block UI: ${name}`,
        });
      }

      const travelInfoPromise = waitForRequisitionApi(page, 'TRAVEL_INFO', { timeout: T.page });
      await page.waitForURL(/\/createRequest/, { timeout: T.page });
      await createRequestPage.verifyPageLoaded();

      const travelInfoResponse = await travelInfoPromise;
      expect(travelInfoResponse).not.toBeNull();
      const travelInfo = (await travelInfoResponse!.json()) as TravelInfoResponse;
      expect(travelInfo.status?.toLowerCase()).toBe('success');
      expect(travelInfo.data?.travelInfo?.travelGeography).toContain('I');

      const formPlan = buildTravelFormPlan(travelInfo.data!.travelInfo, {
        preferInternational: true,
      });
      const formNotes = await createRequestPage.configureFromTravelInfo(travelInfo, {
        preferInternational: true,
      });
      const uniqueNotes = [...new Set([...formPlan.notes, ...formNotes])];
      for (const note of uniqueNotes) {
        testInfo.annotations.push({ type: 'travel-info-api', description: note });
        logger.info(`[FUNNEL] travelInfo: ${note}`);
      }

      const dates = resolveIntRtFlightDates();
      logger.info(
        `[FUNNEL] Trip/flight RT dates: ${dates.label} (dep=${toLocalIsoDate(dates.departure)}, ret=${toLocalIsoDate(dates.returnDate)})`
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
        logger.info(`[FUNNEL] travelInfo: ${msg}`);
      } else {
        testInfo.annotations.push({
          type: 'trip-range',
          description: 'Trip range set on createRequest before Add Services',
        });
      }

      await createRequestPage.clickCreateItineraryAndReachAddServices();
      logger.info('[FUNNEL] Step 2: International Create Itinerary + Add Services OK');
    });

    await test.step('Step 3: Flight widget CCU⇄DAC RT → MyBiz listing redirect', async () => {
      await createRequestPage.clickAddService('Flights');
      await flightWidget.waitForWidgetVisible();
      await flightWidget.selectRoundTripTab();
      await flightWidget.selectAirport('from', FROM_AIRPORT.search, FROM_AIRPORT.code);
      await flightWidget.selectAirport('to', TO_AIRPORT.search, TO_AIRPORT.code);
      const dates = resolveIntRtFlightDates();
      await flightWidget.selectRoundTripDates(dates.departure, dates.returnDate, {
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
            logger.warn('[FUNNEL] Save response body cleared by redirect — will assert via listing URL');
          }
        }
      };
      page.on('response', onSaveResponse);

      page.on('response', onSaveResponse);

      const searchFlightsOnce = async (): Promise<void> => {
        const saveResponsePromise = page.waitForResponse(
          (res) =>
            res.url().includes(API_ENDPOINTS.SAVE_REQUISITION) && res.request().method() === 'POST',
          { timeout: T.page }
        );
        await flightWidget.clickSearchFlights();
        const saveResponse = await saveResponsePromise;
        expect(saveResponse.status()).toBe(200);

        const rdbSection = saveBody?.data?.rdbSection;
        if (rdbSection) {
          if (isMmtIntlFunnelRedirect(rdbSection)) {
            expect(rdbSection.redirectFormData?.flowType).toBe('LISTING');
            logger.info('[FUNNEL] Step 3: mmtAirRedirect confirmed in save API');
          } else if (isLegacyAirRedirect(rdbSection)) {
            testInfo.annotations.push({
              type: 'organic-intl-funnel',
              description: 'Save API returned legacy air redirect — org may use organic INT funnel',
            });
            logger.info('[FUNNEL] Step 3: legacy air redirect in save API — checking landing page');
          }
        } else {
          logger.info('[FUNNEL] Step 3: save body unavailable — asserting redirect from URL');
        }
      };

      await searchAndReachMyBizListing(page, testInfo, searchFlightsOnce, {
        isFlightSelectionPending: () => createRequestPage.isFlightSelectionPending(),
        openSelectFlightWidget: () => createRequestPage.clickSelectFlight(),
        listingTimeoutMs: FUNNEL_INT_REDIRECT_RULES.listingRedirect.waitMs,
        maxAttempts: FUNNEL_INT_REDIRECT_RULES.listingRedirect.maxSearchAttempts,
      });

      page.off('response', onSaveResponse);
      logger.info(`[FUNNEL] Redirected to listing: ${page.url()}`);
    });

    await test.step('Step 4: Funnel listing → review → traveller → add to itinerary', async () => {
      if (process.env.FUNNEL_DYNAMIC === 'true') {
        funnelListing.enableDynamicSessionLogging();
        logger.info('[FUNNEL DYNAMIC] Headed debug — auto-runs known steps, freezes when stuck (no retry)');
      }

      await funnelListing.waitForListingPage(T.slow);

      await test.step('Step 4a-hard: RT Combined View selected, Individual View disabled', async () => {
        await funnelListing.assertMyBizOfficialRoundTripViewSelectionHard();
        testInfo.annotations.push({
          type: 'int-rt-view',
          description: 'PASS — tripType=R, Combined View selected, Individual View disabled',
        });
      });

      // Master toggle: INT_LISTING_CHECKS default ON (soft-fail — continue funnel)
      const listingChecksOn = process.env.INT_LISTING_CHECKS !== 'false';
      if (listingChecksOn) {
        await test.step('Step 4a: Listing contract checks (soft-fail)', async () => {
          const result = await funnelListing.checkListingContract();
          if (result.passed) {
            logger.info('[LISTING CONTRACT] All 3 checks passed');
            testInfo.annotations.push({
              type: 'listing-contract',
              description: 'PASS — Modify Search enabled; BOOKING FOR / PASSENGERS & CLASS disabled',
            });
            return;
          }
          for (const failure of result.failures) {
            testInfo.annotations.push({
              type: 'listing-contract-soft-fail',
              description: failure,
            });
            expect.soft(false, `[LISTING CONTRACT SOFT FAIL] ${failure}`).toBeTruthy();
          }
          logger.warn(
            `[LISTING CONTRACT] ${result.failures.length} soft-fail(s) — continuing funnel`
          );
        });
      } else {
        logger.info('[LISTING CONTRACT] Skipped (INT_LISTING_CHECKS=false)');
        testInfo.annotations.push({
          type: 'listing-contract',
          description: 'SKIPPED — INT_LISTING_CHECKS=false',
        });
      }

      if (process.env.STOP_AT_LISTING_PAGE === 'true') {
        logger.info(`[FUNNEL GUIDE] Stopped at listing — inspect IndiGo/6E cards: ${page.url()}`);
        // eslint-disable-next-line no-console
        console.log(
          '\n⏸️  STOPPED AT LISTING — inspect airline cards / IndiGo. Resume Inspector when done.\n'
        );
        await page.pause();
        return;
      }

      await funnelListing.selectFlightForCurrentEnv();
      await funnelListing.waitForReviewPage(T.slow);

      // Master toggle: INT_REVIEW_CHECKS default ON (soft-fail — continue funnel)
      const reviewChecksOn = process.env.INT_REVIEW_CHECKS !== 'false';
      if (reviewChecksOn) {
        await test.step('Step 4b: Review traveller contract checks (soft-fail)', async () => {
          await funnelListing.ensureTravellerFormExpanded();
          const result = await funnelListing.checkReviewTravellerContract();
          if (result.passed) {
            logger.info('[REVIEW CONTRACT] All checks passed');
            testInfo.annotations.push({
              type: 'review-contract',
              description:
                'PASS — prefilled traveller/GST locked; Booking details Country/Mobile/Email editable',
            });
          } else {
            for (const failure of result.failures) {
              testInfo.annotations.push({
                type: 'review-contract-soft-fail',
                description: failure,
              });
              expect.soft(false, `[REVIEW CONTRACT SOFT FAIL] ${failure}`).toBeTruthy();
            }
            logger.warn(
              `[REVIEW CONTRACT] ${result.failures.length} soft-fail(s) — continuing funnel`
            );
          }
        });
      } else {
        logger.info('[REVIEW CONTRACT] Skipped (INT_REVIEW_CHECKS=false)');
        testInfo.annotations.push({
          type: 'review-contract',
          description: 'SKIPPED — INT_REVIEW_CHECKS=false',
        });
      }

      if (process.env.STOP_AT_REVIEW_PAGE === 'true') {
        await funnelListing.pauseForManualGuideAtReview();
        if (page.url().includes('/requestDetails')) {
          logger.info(`[FUNNEL GUIDE] Manual session ended on requestDetails: ${page.url()}`);
        } else {
          logger.info(`[FUNNEL GUIDE] Manual session ended at: ${page.url()}`);
        }
        return;
      }

      await funnelListing.completeTravellerAndAddToItinerary();
      logger.info('[FUNNEL] Step 4: Flight selected and added to itinerary via funnel');

      // Master toggle: INT_BOOKING_ID_PREFIX_CHECK default ON (soft-fail)
      const bookingIdPrefixOn = process.env.INT_BOOKING_ID_PREFIX_CHECK !== 'false';
      if (bookingIdPrefixOn) {
        await test.step('Step 4c: Booking ID prefix QT/QM (soft-fail)', async () => {
          await funnelListing.resolveBookingIdViaOrchIfNeeded();
          const result = funnelListing.checkCapturedBookingIdPrefix();
          if (result.passed) {
            testInfo.annotations.push({
              type: 'booking-id-prefix',
              description: `PASS — bookingId=${result.bookingId} (QT/QM)`,
            });
            return;
          }
          for (const failure of result.failures) {
            testInfo.annotations.push({
              type: 'booking-id-prefix-soft-fail',
              description: failure,
            });
            expect.soft(false, `[BOOKING ID PREFIX SOFT FAIL] ${failure}`).toBeTruthy();
          }
          logger.warn(
            `[BOOKING ID PREFIX] ${result.failures.length} soft-fail(s) — continuing funnel`
          );
        });
      } else {
        logger.info('[BOOKING ID PREFIX] Skipped (INT_BOOKING_ID_PREFIX_CHECK=false)');
        testInfo.annotations.push({
          type: 'booking-id-prefix',
          description: 'SKIPPED — INT_BOOKING_ID_PREFIX_CHECK=false',
        });
      }
    });

    await test.step('Step 5: Q2T proceed for review → submit request', async () => {
      await page.waitForURL(/\/(createRequest|requestDetails)/, { timeout: T.slow });

      if (page.url().includes('/requestDetails')) {
        logger.info(`[FUNNEL] Step 5: Already on requestDetails — full E2E complete: ${page.url()}`);
        expect(page.url()).toMatch(/\/requestDetails/);
        return;
      }

      logger.info(`[FUNNEL] Step 5: On createRequest — ${page.url()}`);

      await createRequestPage.waitForFlightAddedToItinerary();
      if (page.url().includes('/requestDetails')) {
        logger.info(`[FUNNEL] Step 5: Reached requestDetails during wait — E2E complete: ${page.url()}`);
        return;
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
      logger.info('[FUNNEL] Step 5: Request submitted — full INT funnel E2E complete');
    });
  });
});
