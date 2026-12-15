/**
 * Flow Capture Manual — human shows UI once → evidence under test-results/captures/
 *
 * Env:
 *   FUNNEL_CAPTURE=true          required
 *   CAPTURE_LABEL=hotel-dom      file prefix (default: flow)
 *   CAPTURE_STOP_AT=addServices  login | home | addServices | none
 *     login       → pause on login page (you do everything)
 *     home        → login then pause on /home
 *     addServices → login + domestic requisition → Add Services, then pause (hotel widget onward)
 *     none        → login + home only then pause
 *
 * After Resume: writes .json + .jsonl. Tell agent: update from capture <file>.
 */

import { test, expect } from '@playwright/test';
import { DashboardPage } from '../../../src/pages/dashboard.page';
import { CreateRequestPage } from '../../../src/pages/create-request.page';
import { ensureLoggedIn } from '../../../src/utils/auth-helper';
import { startFlowCapture, isFlowCaptureRequested } from '../../../src/utils/flow-capture';
import { clearAuthStateFileIfFreshSession, isFreshSessionRequested } from '../../../src/utils/fresh-session';
import { waitForRequisitionApi } from '../../../src/utils/api-waits';
import { buildTravelFormPlan } from '../../../src/utils/travel-info-form';
import type { TravelInfoResponse } from '../../../src/models/requisition.models';
import { FUNNEL_DOM_HOTEL_SANITY } from '../../../src/config/funnel-test-data';
import { getHotelTripRangeIso } from '../../../src/utils/date-helpers';
import logger from '../../../src/utils/logger';
import { TEST_TIMEOUT_MS } from '../../../src/config/test-timeout';

test.describe('Flow Capture Manual', () => {
  test.describe.configure({ retries: 0 });
  test.setTimeout(TEST_TIMEOUT_MS);

  test.beforeAll(() => {
    clearAuthStateFileIfFreshSession();
  });

  test.beforeEach(async ({ context }) => {
    if (isFreshSessionRequested()) {
      await context.clearCookies();
    }
  });

  test('CAPTURE: human drives headed UI — write evidence for agent', async ({ page }) => {
    test.skip(
      !isFlowCaptureRequested(),
      'Set FUNNEL_CAPTURE=true (npm run capture:hotel:uat / capture:flow:uat)'
    );

    const label = process.env.CAPTURE_LABEL || 'flow';
    const stopAt = (process.env.CAPTURE_STOP_AT || 'addServices').toLowerCase();

    const capture = await startFlowCapture(page, { label });
    capture.note(`stopAt=${stopAt}`);

    if (stopAt === 'login') {
      await page.goto('/login/', { waitUntil: 'domcontentloaded' });
      capture.note('Paused at login — drive full flow yourself');
      // eslint-disable-next-line no-console
      console.log('\n🎥 Capture at LOGIN — click entire flow, then Resume.\n');
      await page.pause();
      await capture.stop();
      return;
    }

    const loggedIn = await ensureLoggedIn(page);
    expect(loggedIn).toBe(true);

    const dashboardPage = new DashboardPage(page);
    await dashboardPage.navigate();
    await dashboardPage.waitForDashboardLoad();

    if (stopAt === 'home' || stopAt === 'none') {
      capture.note('Paused at home');
      // eslint-disable-next-line no-console
      console.log('\n🎥 Capture at HOME — continue flow manually, then Resume.\n');
      await page.pause();
      await capture.stop();
      return;
    }

    // Default: addServices — drive to Add Services then human continues (hotel Accommodation…)
    const createRequestPage = new CreateRequestPage(page);
    await dashboardPage.clickStartTrip();
    const travelInfoPromise = waitForRequisitionApi(page, 'TRAVEL_INFO', { timeout: 30000 });
    await page.waitForURL(/\/createRequest/, { timeout: 30000 });
    await createRequestPage.verifyPageLoaded();

    const travelInfoResponse = await travelInfoPromise;
    expect(travelInfoResponse).not.toBeNull();
    const travelInfo = (await travelInfoResponse!.json()) as TravelInfoResponse;

    await createRequestPage.configureFromTravelInfo(travelInfo, { preferInternational: false });
    const formPlan = buildTravelFormPlan(travelInfo.data!.travelInfo, { preferInternational: false });
    const trip = getHotelTripRangeIso({
      monthsAhead: FUNNEL_DOM_HOTEL_SANITY.createRequest.tripStartMonthsAhead,
      windowDays: FUNNEL_DOM_HOTEL_SANITY.createRequest.tripWindowDays,
    });
    await createRequestPage.configureTripDatesFromTravelInfo(
      formPlan.requiresTripDates,
      trip.startIso,
      trip.endIso
    );
    await createRequestPage.clickCreateItineraryAndReachAddServices();
    capture.note('Paused at Add Services — open Accommodation / flights and show remaining flow');

    logger.info('[FLOW CAPTURE] At Add Services — your clicks from here are the gold evidence');
    // eslint-disable-next-line no-console
    console.log(
      '\n🎥 Capture at ADD SERVICES\n' +
        '   Click Accommodation → city → times → Search → listing → hotel → review → ADD TO ITINERARY\n' +
        '   Then Resume in Inspector.\n'
    );
    await page.pause();

    const { jsonPath } = await capture.stop();
    logger.info(`[FLOW CAPTURE] Done. Agent: update from capture ${jsonPath}`);
  });
});
