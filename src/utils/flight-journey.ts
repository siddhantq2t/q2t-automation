/**
 * Shared B2B INT flight funnel navigation for listing content specs.
 * Login → INT requisition → Flights widget CCU→DAC → MyBiz listing.
 * Specs share the page in test.describe.serial() after one beforeAll journey.
 */

import { Page, TestInfo } from '@playwright/test';
import { DashboardPage } from '../pages/dashboard.page';
import { CreateRequestPage } from '../pages/create-request.page';
import { FlightWidgetPage } from '../pages/flight-widget.page';
import { FlightFunnelListingPage } from '../pages/flight-funnel-listing.page';
import { FUNNEL_INT_SANITY, FUNNEL_INT_PROD, FUNNEL_INT_REDIRECT_RULES } from '../config/funnel-test-data';
import { ensureLoggedIn } from './auth-helper';
import { searchAndReachMyBizListing } from './funnel-helpers';
import { waitForRequisitionApi } from './api-waits';
import { buildTravelFormPlan } from './travel-info-form';
import { toLocalIsoDate } from './date-helpers';
import { isProductionEnvironment } from './prod-submit-guard';
import { API_ENDPOINTS } from '../config/constants';
import logger from './logger';
import type { TravelInfoResponse } from '../models/requisition.models';

export type FlightJourney = {
  page: Page;
  dashboardPage: DashboardPage;
  createRequestPage: CreateRequestPage;
  flightWidget: FlightWidgetPage;
  funnelListing: FlightFunnelListingPage;
  notes: string[];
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

function resolveIntFlightDates(): {
  tripStart: Date;
  tripEnd: Date;
  flightDaysAhead: number;
  label: string;
} {
  if (isProductionEnvironment()) {
    const tripStart = addMonths(FUNNEL_INT_PROD.monthsAhead);
    const tripEnd = addDays(daysFromToday(tripStart) + 1);
    return {
      tripStart,
      tripEnd,
      flightDaysAhead: daysFromToday(tripStart),
      label: `production +${FUNNEL_INT_PROD.monthsAhead} months`,
    };
  }
  return {
    tripStart: addDays(FUNNEL_INT_SANITY.createRequest.tripStartDaysAhead),
    tripEnd: addDays(FUNNEL_INT_SANITY.createRequest.tripEndDaysAhead),
    flightDaysAhead: FUNNEL_INT_SANITY.flightDaysAhead,
    label: `sanity +${FUNNEL_INT_SANITY.flightDaysAhead} days`,
  };
}

/**
 * Login → INT createRequest → Flights widget → /funnel/flights/listing.
 * Does not select a fare — listing content specs assert the sticky search bar here.
 */
export async function reachFlightListing(
  page: Page,
  testInfo: TestInfo
): Promise<FlightJourney> {
  const { from: FROM_AIRPORT, to: TO_AIRPORT } = FUNNEL_INT_SANITY.route;
  const dashboardPage = new DashboardPage(page);
  const createRequestPage = new CreateRequestPage(page);
  const flightWidget = new FlightWidgetPage(page);
  const funnelListing = new FlightFunnelListingPage(page);
  const notes: string[] = [];

  const loggedIn = await ensureLoggedIn(page);
  if (!loggedIn) {
    throw new Error('Login failed — cannot reach INT flight listing');
  }
  await dashboardPage.navigate();
  await dashboardPage.waitForDashboardLoad();
  logger.info('[FLIGHT JOURNEY] Logged in, dashboard ready');

  const overlayResult = await dashboardPage.clickStartTrip();
  for (const name of overlayResult.dismissed) {
    notes.push(`Non-fatal overlay dismissed: ${name}`);
  }

  const travelInfoPromise = waitForRequisitionApi(page, 'TRAVEL_INFO', { timeout: 30000 });
  await page.waitForURL(/\/createRequest/, { timeout: 30000 });
  await createRequestPage.verifyPageLoaded();

  const travelInfoResponse = await travelInfoPromise;
  if (!travelInfoResponse) {
    throw new Error('GET /requisition/travelInfo never responded');
  }
  const travelInfo = (await travelInfoResponse.json()) as TravelInfoResponse;
  if (!travelInfo.data?.travelInfo) {
    throw new Error('travelInfo missing in GET /requisition/travelInfo response');
  }

  const formPlan = buildTravelFormPlan(travelInfo.data.travelInfo, { preferInternational: true });
  const formNotes = await createRequestPage.configureFromTravelInfo(travelInfo, {
    preferInternational: true,
  });
  notes.push(...new Set([...formPlan.notes, ...formNotes]));

  const dates = resolveIntFlightDates();
  notes.push(`flight dates: ${dates.label}`);
  const dateSkipReason = await createRequestPage.configureTripDatesFromTravelInfo(
    formPlan.requiresTripDates,
    toLocalIsoDate(dates.tripStart),
    toLocalIsoDate(dates.tripEnd)
  );
  if (dateSkipReason) {
    notes.push(`createRequest trip dates skipped: ${dateSkipReason}`);
  }

  await createRequestPage.clickCreateItineraryAndReachAddServices();
  logger.info('[FLIGHT JOURNEY] Add Services ready');

  await createRequestPage.clickAddService('Flights');
  await flightWidget.waitForWidgetVisible();
  await flightWidget.selectOneWayTab();
  await flightWidget.selectAirport('from', FROM_AIRPORT.search, FROM_AIRPORT.code);
  await flightWidget.selectAirport('to', TO_AIRPORT.search, TO_AIRPORT.code);
  await flightWidget.selectDepartureDateDaysFromToday(dates.flightDaysAhead, {
    tripRangeWasSet: dateSkipReason == null && formPlan.requiresTripDates,
  });

  const searchFlightsOnce = async (): Promise<void> => {
    const saveResponsePromise = page.waitForResponse(
      (res) =>
        res.url().includes(API_ENDPOINTS.SAVE_REQUISITION) && res.request().method() === 'POST',
      { timeout: 60000 }
    );
    await flightWidget.clickSearchFlights();
    const saveResponse = await saveResponsePromise;
    if (saveResponse.status() !== 200) {
      throw new Error(`SAVE_REQUISITION status ${saveResponse.status()}`);
    }
  };

  await searchAndReachMyBizListing(page, testInfo, searchFlightsOnce, {
    isFlightSelectionPending: () => createRequestPage.isFlightSelectionPending(),
    openSelectFlightWidget: () => createRequestPage.clickSelectFlight(),
    listingTimeoutMs: FUNNEL_INT_REDIRECT_RULES.listingRedirect.waitMs,
    maxAttempts: FUNNEL_INT_REDIRECT_RULES.listingRedirect.maxSearchAttempts,
  });

  await funnelListing.waitForListingPage(120000);
  logger.info(`[FLIGHT JOURNEY] On listing: ${page.url()}`);

  return {
    page,
    dashboardPage,
    createRequestPage,
    flightWidget,
    funnelListing,
    notes,
  };
}
