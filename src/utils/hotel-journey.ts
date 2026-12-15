/**
 * Shared B2B hotel funnel navigation for the TC_HOTEL_* content specs.
 *
 * Replaces the legacy flat `helpers/navigation.ts` three-function API
 * (navigateToHotelDetailPage / navigateToHotelDetailReviewSection / navigateToHotelReviewPage)
 * with the same three reach points composed entirely from existing page objects.
 *
 * Reaching details costs 3-5 minutes, so each spec calls one of these once in
 * `test.beforeAll` and shares the page across a `test.describe.serial()` block.
 */

import { Page, TestInfo } from '@playwright/test';
import { DashboardPage } from '../pages/dashboard.page';
import { CreateRequestPage } from '../pages/create-request.page';
import { HotelWidgetPage } from '../pages/hotel-widget.page';
import { HotelFunnelListingPage } from '../pages/hotel-funnel-listing.page';
import { createB2BHotelFunnelLocators } from '../config/funnel-locators';
import {
  FUNNEL_DOM_HOTEL_SANITY,
  FUNNEL_DOM_HOTEL_REDIRECT_RULES,
  FUNNEL_HOTEL_CONTENT_SUITE,
} from '../config/funnel-test-data';
import { ensureLoggedIn } from './auth-helper';
import { searchAndReachMyBizHotelListing } from './funnel-helpers';
import { waitForRequisitionApi } from './api-waits';
import { buildTravelFormPlan } from './travel-info-form';
import { getHotelTripRangeIso } from './date-helpers';
import logger from './logger';
import type { TravelInfoResponse } from '../models/requisition.models';
import { T } from '../config/timeouts';

export type HotelJourneyOptions = {
  /** Hotel widget city search term — defaults to FUNNEL_DOM_HOTEL_SANITY.city.search */
  city?: string;
  /** Log every navigation + funnel API while the journey runs (FUNNEL_DYNAMIC debug) */
  dynamicLogging?: boolean;
};

/** Page objects built during the journey — specs reuse them instead of re-instantiating */
export type HotelJourney = {
  page: Page;
  dashboardPage: DashboardPage;
  createRequestPage: CreateRequestPage;
  hotelWidget: HotelWidgetPage;
  hotelFunnel: HotelFunnelListingPage;
  /** travelInfo-driven form decisions, worth pushing to testInfo.annotations */
  notes: string[];
};

/**
 * A hotel content spec has nothing to assert against when the org falls back to
 * NON_AVAILABILITY_FLOW, so the journey fails loudly rather than silently passing.
 */
const NON_AVAILABILITY_ERROR =
  'NON_AVAILABILITY_FLOW: Search Accommodation stayed on /createRequest with an Accommodation ' +
  'summary instead of redirecting to /funnel/hotels/listing. There is no MyBiz listing to assert ' +
  'against — check UAT hotel inventory for the configured city before re-running.';

/**
 * Login → domestic requisition → Accommodation widget → MyBiz hotel listing.
 * Mirrors steps 1-3 of mybiz-dom-hotel-funnel.sanity.spec.ts.
 */
export async function reachHotelListing(
  page: Page,
  testInfo: TestInfo,
  options: HotelJourneyOptions = {}
): Promise<HotelJourney> {
  const city = options.city ?? FUNNEL_DOM_HOTEL_SANITY.city.search;
  const dashboardPage = new DashboardPage(page);
  const createRequestPage = new CreateRequestPage(page);
  const hotelWidget = new HotelWidgetPage(page);
  const hotelFunnel = new HotelFunnelListingPage(page);
  const notes: string[] = [];

  if (options.dynamicLogging) {
    hotelFunnel.enableDynamicSessionLogging();
  }

  const loggedIn = await ensureLoggedIn(page);
  if (!loggedIn) {
    throw new Error('Login failed — cannot reach the hotel funnel');
  }
  await dashboardPage.navigate();
  await dashboardPage.waitForDashboardLoad();
  logger.info('[HOTEL JOURNEY] Logged in, dashboard ready');

  const overlayResult = await dashboardPage.clickStartTrip();
  for (const name of overlayResult.dismissed) {
    notes.push(`Non-fatal overlay dismissed: ${name}`);
  }

  const travelInfoPromise = waitForRequisitionApi(page, 'TRAVEL_INFO', { timeout: T.page });
  await page.waitForURL(/\/createRequest/, { timeout: T.page });
  await createRequestPage.verifyPageLoaded();

  const travelInfoResponse = await travelInfoPromise;
  if (!travelInfoResponse) {
    throw new Error('GET /requisition/travelInfo never responded — cannot configure the requisition');
  }
  const travelInfo = (await travelInfoResponse.json()) as TravelInfoResponse;
  if (!travelInfo.data?.travelInfo) {
    throw new Error('travelInfo missing in GET /requisition/travelInfo response');
  }

  const formPlan = buildTravelFormPlan(travelInfo.data.travelInfo, { preferInternational: false });
  const formNotes = await createRequestPage.configureFromTravelInfo(travelInfo, {
    preferInternational: false,
  });
  notes.push(...new Set([...formPlan.notes, ...formNotes]));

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
    notes.push(`createRequest trip DateSelect skipped: ${dateSkipReason}`);
  }

  await createRequestPage.clickCreateItineraryAndReachAddServices();
  logger.info('[HOTEL JOURNEY] Create Itinerary → Add Services OK');

  await createRequestPage.clickAddService('Accommodation');
  await hotelWidget.waitForWidgetVisible();
  await hotelWidget.fillSearchCriteria(city);

  const searchHotelOnce = async (): Promise<void> => {
    await hotelWidget.clickSearchAccommodation();
    await hotelWidget.waitForRedirectLoader();
  };

  const outcome = await searchAndReachMyBizHotelListing(page, testInfo, searchHotelOnce, {
    isHotelSelectionPending: () => createRequestPage.isHotelSelectionPending(),
    openSelectHotelWidget: () => createRequestPage.clickSelectHotel(),
    listingTimeoutMs: FUNNEL_DOM_HOTEL_REDIRECT_RULES.listingRedirect.waitMs,
    maxAttempts: FUNNEL_DOM_HOTEL_REDIRECT_RULES.listingRedirect.maxSearchAttempts,
  });

  if (outcome === 'non_availability') {
    throw new Error(NON_AVAILABILITY_ERROR);
  }

  await dismissHotelOkayModalIfShown(page);
  await hotelFunnel.waitForListingPage(FUNNEL_HOTEL_CONTENT_SUITE.timeouts.detailsReadyMs);
  logger.info(`[HOTEL JOURNEY] On hotel listing: ${page.url()}`);

  return { page, dashboardPage, createRequestPage, hotelWidget, hotelFunnel, notes };
}

/** reachHotelListing + select a hotel card → /funnel/hotels/details ready */
export async function reachHotelDetails(
  page: Page,
  testInfo: TestInfo,
  options: HotelJourneyOptions = {}
): Promise<HotelJourney> {
  const journey = await reachHotelListing(page, testInfo, options);

  const prep = await journey.hotelFunnel.prepareListingWithInPolicyHotels();
  if (prep === 'no_in_policy_hotels') {
    throw new Error(
      '[HOTEL FUNNEL] NO_IN_POLICY_HOTELS — Exclude Out of Policy applied; no in-policy hotels; stopped at listing'
    );
  }

  const maxSoldOutRetries = 3;
  let nextCardIndex = 0;
  for (let soldOutTry = 0; soldOutTry < maxSoldOutRetries; soldOutTry++) {
    const cardIndex = await journey.hotelFunnel.selectPreferredHotel(nextCardIndex);
    const detailsOutcome = await journey.hotelFunnel.waitForDetailsPage(
      FUNNEL_HOTEL_CONTENT_SUITE.timeouts.detailsReadyMs
    );
    if (detailsOutcome === 'sold_out') {
      const recovered = await journey.hotelFunnel.recoverFromPropertySoldOutToListing(
        FUNNEL_HOTEL_CONTENT_SUITE.timeouts.detailsReadyMs
      );
      if (!recovered || soldOutTry === maxSoldOutRetries - 1) {
        throw new Error(
          '[HOTEL JOURNEY] Property sold out — CHOOSE ANOTHER HOTEL did not reach bookable details'
        );
      }
      nextCardIndex = cardIndex + 1;
      logger.warn(`[HOTEL JOURNEY] Sold out — retry hotel card (${soldOutTry + 1}/${maxSoldOutRetries})`);
      continue;
    }
    break;
  }
  logger.info(`[HOTEL JOURNEY] On hotel details: ${page.url()}`);

  return journey;
}

/**
 * reachHotelDetails + Book Now / Select room → /funnel/hotels/review ready.
 *
 * Uses selectHotelThroughReviewReady so a hotel whose review-component fails on the
 * B2B backend is retried against the next card, matching the sanity spec.
 */
export async function reachHotelReview(
  page: Page,
  testInfo: TestInfo,
  options: HotelJourneyOptions = {}
): Promise<HotelJourney> {
  const journey = await reachHotelListing(page, testInfo, options);

  await journey.hotelFunnel.selectHotelThroughReviewReady().then(async (outcome) => {
    if (outcome === 'no_in_policy_hotels') {
      throw new Error(
        '[HOTEL FUNNEL] NO_IN_POLICY_HOTELS — Exclude Out of Policy applied; no in-policy hotels; stopped at listing'
      );
    }
  });
  await dismissHotelOkayModalIfShown(page);
  logger.info(`[HOTEL JOURNEY] On hotel review: ${page.url()}`);

  return journey;
}

/**
 * Click the OKAY acknowledgement if it is on screen.
 *
 * The legacy helpers clicked OKAY unconditionally after Search Accommodation and after
 * Book Now, which fails whenever the modal is absent. Returns whether it was clicked so
 * a spec can record that the modal still exists in the current UI.
 */
export async function dismissHotelOkayModalIfShown(page: Page): Promise<boolean> {
  const okay = createB2BHotelFunnelLocators(page).okayButton;
  if (!(await okay.isVisible({ timeout: T.probe }).catch(() => false))) {
    return false;
  }
  await okay.click().catch(() => null);
  logger.info('[HOTEL JOURNEY] Dismissed OKAY acknowledgement modal');
  return true;
}
