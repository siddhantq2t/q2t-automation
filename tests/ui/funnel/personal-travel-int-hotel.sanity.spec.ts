/**
 * Hotel Int Personal — MMT Personal Travel hotels (international).
 * Login → PERSONAL TRAVEL → Hotels → Start booking → Dubai → stay dates →
 * guests+ → SEARCH → preferred/first hotel → Book Now → COMPLETE BOOKING →
 * payment peek ~2s → close (do not pay).
 *
 * Codegen capture (Dubai / Citymax / COMPLETE BOOKING); dates are day-offset
 * dynamic (not hardcoded Nov 26/28).
 */

import { test } from '@playwright/test';
import { DashboardPage } from '../../../src/pages/dashboard.page';
import { PersonalTravelHotelPage } from '../../../src/pages/personal-travel-hotel.page';
import { ensureLoggedIn } from '../../../src/utils/auth-helper';
import { installProdSubmitNetworkGuard } from '../../../src/utils/prod-submit-guard';
import { addTestMetadata } from '../../../src/utils/test-helpers';
import { FUNNEL_HOTEL_CONTENT_SUITE } from '../../../src/config/funnel-test-data';
import config from '../../../src/config/env.config';
import logger from '../../../src/utils/logger';
import { TEST_TIMEOUT_MS } from '../../../src/config/test-timeout';

const INT = FUNNEL_HOTEL_CONTENT_SUITE.personalTravelInt;

test.describe.serial('Hotel Int Personal', () => {
  test.describe.configure({ retries: 0 });
  test.setTimeout(TEST_TIMEOUT_MS);

  test.afterEach(async ({ page }, testInfo) => {
    if (testInfo.status === testInfo.expectedStatus) {
      return;
    }

    logger.error('='.repeat(60));
    logger.error('[PERSONAL TRAVEL INT HOTEL DEBUG] TEST FAILED — browser session preserved');
    logger.error(
      `[PERSONAL TRAVEL INT HOTEL DEBUG] Error: ${testInfo.error?.message ?? 'Unknown failure'}`
    );
    logger.error(`[PERSONAL TRAVEL INT HOTEL DEBUG] URL at failure: ${page.url()}`);
    logger.error('='.repeat(60));

    if (process.env.PAUSE_ON_FAILURE === 'true') {
      // eslint-disable-next-line no-console
      console.log(
        '\n⏸️  Hotel Int Personal failed — browser frozen. Fix in browser or tell the agent, then Resume.\n'
      );
      await page.pause();
    }
  });

  test('TC_PERSONAL_HOTEL_INT_001: PERSONAL TRAVEL → Hotels → Dubai → Book Now → COMPLETE BOOKING peek', async ({
    page,
  }, testInfo) => {
    await installProdSubmitNetworkGuard(page);

    addTestMetadata(testInfo, {
      purpose:
        'Personal (non-corporate) international hotel booking on MMT Personal Travel — ' +
        'Dubai search through COMPLETE BOOKING payment peek',
      conditions: `User ${config.testUser.username}; city=${INT.citySearch}; check-in +${INT.stay.checkInDaysAhead}d, nights=${INT.stay.checkOutDaysAfterCheckIn}; guests +${INT.guests.extraAdultClicks}`,
      expectedBehavior:
        'Listing → Book Now → COMPLETE BOOKING opens payment briefly then closes; payment not completed',
      businessRule:
        'Personal Travel is employee-paid outside corporate requisition — never Submit /requisition',
      uiComponent: 'Q2T PERSONAL TRAVEL → MMT hotel widget (INT city)',
    });

    const dashboardPage = new DashboardPage(page);
    const hotel = new PersonalTravelHotelPage(page);

    await test.step('Step 1: Login and open dashboard', async () => {
      const loggedIn = await ensureLoggedIn(page);
      if (!loggedIn) {
        throw new Error('Login failed — cannot reach Personal Travel hotel surface');
      }
      await dashboardPage.navigate();
      await dashboardPage.waitForDashboardLoad();
      logger.info('[PERSONAL TRAVEL INT HOTEL] Step 1: Login + dashboard OK');
    });

    await test.step('Step 2: PERSONAL TRAVEL → Hotels → Start booking', async () => {
      await hotel.openHotelBookingWidget();
    });

    await test.step('Step 3: Dubai city + stay dates + guests', async () => {
      await hotel.searchCity(INT.citySearch, INT.cityOptionText, INT.cityOptionExact);
      await hotel.selectStayDates(
        INT.stay.checkInDaysAhead,
        INT.stay.checkOutDaysAfterCheckIn
      );
      if (INT.guests.extraAdultClicks > 0) {
        await hotel.bumpAdultGuests(INT.guests.extraAdultClicks);
      }
    });

    await test.step('Step 4: SEARCH → preferred/first hotel', async () => {
      await hotel.searchHotels();
      await hotel.selectPreferredOrFirstHotel(INT.preferredHotelPattern);
    });

    await test.step('Step 5: Book Now → COMPLETE BOOKING payment peek', async () => {
      await hotel.handleConfirmRoomPopupIfShown();
      const cta = await hotel.requestToBookOrBookNow();
      logger.info(`[PERSONAL TRAVEL INT HOTEL] Booking CTA used: ${cta}`);

      const okayShown = await hotel.acknowledgeOkayIfShown();
      testInfo.annotations.push({
        type: 'platform-behaviour',
        description: okayShown
          ? 'OKAY acknowledgement appeared after booking CTA'
          : 'No OKAY — landed on review / COMPLETE BOOKING',
      });

      await hotel.completeBookingPeekPayment();
      logger.info('[PERSONAL TRAVEL INT HOTEL] Step 5 complete — payment peeked, not paid');
    });
  });
});
