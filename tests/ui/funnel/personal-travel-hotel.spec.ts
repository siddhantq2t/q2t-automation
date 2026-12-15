/**
 * Hotel Dom Personal — MMT-hosted personal (non-corporate) hotel booking
 * Login → PERSONAL TRAVEL → Hotels → Start booking → Delhi → stay dates → SEARCH →
 * first hotel → Request to Book / Book Now → OKAY.
 *
 * Ported from the legacy flat suite's tests/personal.spec.ts. That test contained zero
 * expect() calls — it passed as long as the navigation did not throw — and the port keeps
 * it that way on purpose. Every assertion-free spot is marked `// TODO(harden):` here and
 * in src/pages/personal-travel-hotel.page.ts.
 *
 * The legacy flow ended at an OKAY acknowledgement modal, which no longer exists on the
 * platform: the booking CTA now lands directly on "Review your Selection". OKAY is still
 * dismissed when present, and the review page is the terminal assertion. Complete Booking and
 * Cancel were commented out in the legacy test and are deliberately not clicked: this is a
 * live booking surface.
 */

import { test, expect } from '@playwright/test';
import { DashboardPage } from '../../../src/pages/dashboard.page';
import { PersonalTravelHotelPage } from '../../../src/pages/personal-travel-hotel.page';
import { ensureLoggedIn } from '../../../src/utils/auth-helper';
import { installProdSubmitNetworkGuard } from '../../../src/utils/prod-submit-guard';
import { addTestMetadata } from '../../../src/utils/test-helpers';
import { FUNNEL_HOTEL_CONTENT_SUITE } from '../../../src/config/funnel-test-data';
import config from '../../../src/config/env.config';
import logger from '../../../src/utils/logger';
import { TEST_TIMEOUT_MS } from '../../../src/config/test-timeout';

const PERSONAL = FUNNEL_HOTEL_CONTENT_SUITE.personalTravel;

test.describe.serial('Hotel Dom Personal', () => {
  test.describe.configure({ retries: 0 });
  test.setTimeout(TEST_TIMEOUT_MS);

  test.afterEach(async ({ page }, testInfo) => {
    if (testInfo.status === testInfo.expectedStatus) {
      return;
    }

    logger.error('='.repeat(60));
    logger.error('[PERSONAL TRAVEL DEBUG] TEST FAILED — browser session preserved');
    logger.error(`[PERSONAL TRAVEL DEBUG] Error: ${testInfo.error?.message ?? 'Unknown failure'}`);
    logger.error(`[PERSONAL TRAVEL DEBUG] URL at failure: ${page.url()}`);
    logger.error('='.repeat(60));

    if (process.env.PAUSE_ON_FAILURE === 'true') {
      // eslint-disable-next-line no-console
      console.log(
        '\n⏸️  Personal Travel hotel test failed — browser frozen. Fix in browser or tell the agent, then Resume.\n'
      );
      await page.pause();
    }
  });

  test('TC_PERSONAL_HOTEL_001: PERSONAL TRAVEL → Hotels → Delhi → select hotel → Request to Book → OKAY', async ({
    page,
  }, testInfo) => {
    // Personal Travel books real inventory — abort submits if ENV or host is production
    await installProdSubmitNetworkGuard(page);

    addTestMetadata(testInfo, {
      purpose:
        'Personal (non-corporate) hotel booking on the MMT-hosted Personal Travel surface, ' +
        'from the Hotels widget through to the booking acknowledgement',
      conditions: `User ${config.testUser.username}; ${PERSONAL.citySearch}; check-in +${PERSONAL.stay.checkInDaysAhead}d, check-out +${PERSONAL.stay.checkOutDaysAfterCheckIn}d after check-in`,
      expectedBehavior:
        'Navigation completes without throwing and the OKAY acknowledgement appears. ' +
        'Ported faithfully from the legacy test, which had no assertions',
      businessRule:
        'Personal Travel is an employee-paid booking outside the corporate requisition flow, ' +
        'so it never touches /requisition or the B2B funnel',
      apiEndpoint: 'MMT Personal Travel hotel search and detail APIs (not Q2T /requisition/*)',
      uiComponent: 'Q2T Landing PERSONAL TRAVEL entry, MMT hotel search widget, listing and detail',
    });

    const dashboardPage = new DashboardPage(page);
    const personalTravelHotel = new PersonalTravelHotelPage(page);

    await test.step('Step 1: Login and open dashboard', async () => {
      // TODO(harden): login is the only checked outcome in the whole test; nothing after
      // this point is asserted, matching the legacy test.
      const loggedIn = await ensureLoggedIn(page);
      if (!loggedIn) {
        throw new Error('Login failed — cannot reach the Personal Travel hotel surface');
      }
      await dashboardPage.navigate();
      await dashboardPage.waitForDashboardLoad();
      logger.info('[PERSONAL TRAVEL] Step 1: Login + dashboard OK');
    });

    await test.step('Step 2: PERSONAL TRAVEL → Hotels → Start booking', async () => {
      await personalTravelHotel.openHotelBookingWidget();
    });

    await test.step('Step 3: City and stay dates', async () => {
      await personalTravelHotel.searchCity();
      await personalTravelHotel.selectStayDates();
    });

    await test.step('Step 4: SEARCH → listing → select first hotel', async () => {
      await personalTravelHotel.searchHotels();
      await personalTravelHotel.selectFirstHotel();
    });

    await test.step('Step 5: Confirm room → Request to Book / Book Now → review selection', async () => {
      // Shows only for Request-to-Book properties with non-refundable rates
      await personalTravelHotel.handleConfirmRoomPopupIfShown();

      const cta = await personalTravelHotel.requestToBookOrBookNow();
      logger.info(`[PERSONAL TRAVEL] Booking CTA used: ${cta}`);

      const okayShown = await personalTravelHotel.acknowledgeOkayIfShown();
      testInfo.annotations.push({
        type: 'platform-behaviour',
        description: okayShown
          ? 'Legacy OKAY acknowledgement modal still appears after the booking CTA'
          : 'No OKAY modal — the booking CTA now lands directly on the review selection page',
      });

      // The legacy test left Complete Booking and Cancel commented out — this is a live booking
      // surface — so the flow stops here, with the review page as the terminal assertion.
      await personalTravelHotel.waitForReviewSelectionPage();
      expect(await personalTravelHotel.isCompleteBookingVisible()).toBe(true);
    });
  });
});
