/**
 * MMT-hosted Personal Travel hotel booking — PERSONAL TRAVEL → Hotels → Start booking →
 * city → stay dates → SEARCH → hotel card → Request to Book / Book Now → OKAY.
 *
 * Ported from the legacy flat suite's tests/personal.spec.ts (+ helpers/hotels.ts,
 * helpers/dates.ts). This is the one hotel surface the B2B corporate funnel never reaches,
 * so it does not share src/utils/hotel-journey.ts.
 *
 * The port is deliberately faithful: the legacy test had no assertions and swallowed every
 * optional interaction, so the methods here return void/boolean and log instead of asserting.
 * Each tolerant spot is marked `// TODO(harden):` for the follow-up pass.
 *
 * The flow intentionally stops at the OKAY acknowledgement. `Complete Booking` and `Cancel`
 * were commented out in the legacy test — this is a live booking surface — and stay
 * unimplemented here (their locator keys exist for whoever extends the flow).
 */

import { Page } from '@playwright/test';
import {
  createPersonalTravelHotelLocators,
  PersonalTravelHotelLocators,
} from '../config/funnel-locators';
import { FUNNEL_HOTEL_CONTENT_SUITE } from '../config/funnel-test-data';
import { selectCalendarDates } from '../utils/date-helpers';
import { handleConfirmRoomPopup } from '../utils/modal-handlers';
import { clickPayCtaAndPeekPaymentPage } from '../utils/personal-payment-peek';
import { DashboardPage } from './dashboard.page';
import logger from '../utils/logger';
import { T, PAUSE } from '../config/timeouts';

const PERSONAL = FUNNEL_HOTEL_CONTENT_SUITE.personalTravel;
const TIMEOUTS = FUNNEL_HOTEL_CONTENT_SUITE.timeouts;

/** Legacy selectFirstHotel walked the first card plus the next three */
const MAX_HOTEL_CARDS_TO_TRY = 4;

export class PersonalTravelHotelPage {
  private readonly loc: PersonalTravelHotelLocators;

  constructor(private readonly page: Page) {
    this.loc = createPersonalTravelHotelLocators(page);
  }

  currentUrl(): string {
    return this.page.url();
  }

  /** PERSONAL TRAVEL → Hotels → Start booking, leaving the search widget on screen */
  async openHotelBookingWidget(): Promise<void> {
    const dashboard = new DashboardPage(this.page);
    await dashboard.clickPersonalTravel();
    logger.info('[PERSONAL TRAVEL] Opened PERSONAL TRAVEL');

    await this.loc.hotelsTab.click();
    logger.info('[PERSONAL TRAVEL] Opened the Hotels tab');

    await this.loc.startBookingButton.waitFor({
      state: 'visible',
      timeout: TIMEOUTS.contentVisibleMs,
    });
    await this.loc.startBookingButton.click();
    await this.page.waitForLoadState('networkidle');
    logger.info('[PERSONAL TRAVEL] Clicked Start booking — hotel search widget ready');
  }

  /**
   * Fill the city autosuggest and pick the matching row.
   * @param optionText autosuggest row — Dom concatenated, Int often exact city label
   */
  async searchCity(
    cityText: string = PERSONAL.citySearch,
    optionText: string = PERSONAL.cityOptionText,
    exact = PERSONAL.cityOptionExact
  ): Promise<void> {
    await this.loc.cityField.click();
    await this.loc.cityInput.fill(cityText);
    await this.loc.cityOptionByText(optionText, exact).click();
    await this.page.waitForLoadState('networkidle');
    logger.info(
      `[PERSONAL TRAVEL] Selected city "${cityText}" via autosuggest "${optionText}" (exact=${exact})`
    );
  }

  /** Codegen guest stepper — click + N times when visible */
  async bumpAdultGuests(clicks: number): Promise<void> {
    for (let i = 0; i < clicks; i++) {
      if (!(await this.loc.guestPlusButton.isVisible({ timeout: T.probe }).catch(() => false))) {
        logger.info('[PERSONAL TRAVEL] Guest + not visible — stop bump');
        return;
      }
      await this.loc.guestPlusButton.click();
      logger.info(`[PERSONAL TRAVEL] Guest + click ${i + 1}/${clicks}`);
    }
  }

  /**
   * Pick the stay window in the calendar that opens with the city selection.
   *
   * Day-offset based, as the legacy test was (check-in +4 days, check-out +5 days after
   * check-in), not the +months window the B2B hotel widget uses.
   */
  async selectStayDates(
    checkInDaysAhead: number = PERSONAL.stay.checkInDaysAhead,
    checkOutDaysAfterCheckIn: number = PERSONAL.stay.checkOutDaysAfterCheckIn
  ): Promise<void> {
    // TODO(harden): selectCalendarDates falls back to any enabled day and swallows the
    // close-calendar failure, so the selected stay window is never verified.
    await selectCalendarDates(this.page, checkInDaysAhead, checkOutDaysAfterCheckIn);
    logger.info(
      `[PERSONAL TRAVEL] Stay selected: check-in +${checkInDaysAhead}d, ` +
        `check-out +${checkOutDaysAfterCheckIn}d after check-in`
    );
  }

  /** Click SEARCH and wait out the .cirLoaderWpr circular loader */
  async searchHotels(): Promise<void> {
    await this.loc.searchButton.waitFor({
      state: 'visible',
      timeout: TIMEOUTS.contentVisibleMs,
    });
    await this.loc.searchButton.click();
    logger.info('[PERSONAL TRAVEL] Clicked SEARCH');

    // TODO(harden): the loader is often gone before the first poll, so its appearance is
    // not asserted — only its disappearance is waited on.
    await this.loc.searchLoader
      .waitFor({ state: 'visible', timeout: PERSONAL.loaderVisibleTimeoutMs })
      .catch(() => null);
    await this.loc.searchLoader.waitFor({
      state: 'detached',
      timeout: PERSONAL.loaderDetachedTimeoutMs,
    });
    logger.info('[PERSONAL TRAVEL] Search loader cleared');

    await this.page.waitForLoadState('networkidle');
  }

  /**
   * Prefer a named hotel (codegen Int: Citymax Hotel Bur Dubai); else first usable card.
   */
  async selectPreferredOrFirstHotel(namePattern?: RegExp): Promise<void> {
    if (namePattern) {
      const named = this.page.getByText(namePattern).first();
      if (
        await named
          .isVisible({
            timeout: FUNNEL_HOTEL_CONTENT_SUITE.personalTravelInt.loaderDetachedTimeoutMs,
          })
          .catch(() => false)
      ) {
        await named.click();
        await this.page.waitForTimeout(PAUSE.long);
        await this.page.waitForLoadState('networkidle');
        logger.info(
          `[PERSONAL TRAVEL] Selected preferred hotel ${namePattern}: ${this.currentUrl()}`
        );
        return;
      }
      logger.warn(
        `[PERSONAL TRAVEL] Preferred hotel ${namePattern} not found — falling back to first card`
      );
    }
    await this.selectFirstHotel();
  }

  /**
   * Click the first usable hotel card.
   *
   * networkidle can settle before the search API returns, so this waits on the cards
   * themselves, then tries up to the first four, skipping hidden and disabled ones.
   * Falls back to clicking the first card outright, exactly as the legacy helper did.
   *
   * @throws when no card ever renders — there is nothing to book
   */
  async selectFirstHotel(): Promise<void> {
    const cardsVisible = await this.loc.hotelCards
      .first()
      .waitFor({ state: 'visible', timeout: PERSONAL.loaderDetachedTimeoutMs })
      .then(() => true)
      .catch(() => false);

    if (!cardsVisible) {
      await this.page.waitForLoadState('networkidle');
      await this.page.waitForTimeout(PAUSE.long);
    }

    const cardCount = await this.loc.hotelCards.count();
    if (cardCount === 0) {
      throw new Error(
        '[PERSONAL TRAVEL] No hotel cards on the listing — the search never returned results'
      );
    }
    logger.info(`[PERSONAL TRAVEL] ${cardCount} hotel card(s) on the listing`);

    for (let i = 0; i < Math.min(cardCount, MAX_HOTEL_CARDS_TO_TRY); i++) {
      const card = this.loc.hotelCards.nth(i);

      if (!(await card.isVisible().catch(() => false))) {
        continue;
      }
      if (await this.isCardDisabled(i)) {
        logger.info(`[PERSONAL TRAVEL] Hotel card ${i + 1} is disabled, skipping`);
        continue;
      }

      // TODO(harden): the legacy helper also skipped cards with no image/price node. That
      // probe needed an inline sub-selector and never changed the outcome (its fallback
      // clicked the first card regardless), so it is not ported.
      try {
        await card.click({ timeout: T.probeLong });
      } catch (error) {
        logger.warn(`[PERSONAL TRAVEL] Could not click hotel card ${i + 1}: ${error}`);
        continue;
      }
      await this.page.waitForTimeout(PAUSE.long);

      // TODO(harden): "details" or "hotel" anywhere in the URL is a very weak proof of
      // navigation — the MMT listing URL already contains "hotel".
      if (this.hasNavigatedToHotel()) {
        logger.info(`[PERSONAL TRAVEL] Selected hotel card ${i + 1}: ${this.currentUrl()}`);
        await this.page.waitForLoadState('networkidle');
        return;
      }
    }

    logger.warn(
      `[PERSONAL TRAVEL] None of the first ${MAX_HOTEL_CARDS_TO_TRY} cards navigated — ` +
        'falling back to the first card'
    );
    await this.loc.hotelCards.first().click();
    await this.page.waitForTimeout(PAUSE.long);
    await this.page.waitForLoadState('networkidle');
    logger.info(`[PERSONAL TRAVEL] Clicked the first hotel card: ${this.currentUrl()}`);
  }

  /**
   * Dismiss the "Confirm this room?" non-refundable interstitial via CONTINUE BOOKING.
   *
   * No-op when the popup is absent — it only shows for Request-to-Book properties.
   */
  async handleConfirmRoomPopupIfShown(): Promise<void> {
    // TODO(harden): handleConfirmRoomPopup swallows everything, including the case where
    // the popup is on screen but CONTINUE BOOKING is missing.
    await handleConfirmRoomPopup(this.page);
  }

  /**
   * Click Request to Book when the property offers it, otherwise Book Now, then clear the
   * confirm-room popup that either click can raise.
   *
   * @returns the CTA that was clicked
   */
  async requestToBookOrBookNow(): Promise<'requestToBook' | 'bookNow'> {
    const hasRequestToBook = (await this.loc.requestToBookButton.count()) > 0;
    const requestToBookVisible =
      hasRequestToBook && (await this.loc.requestToBookButton.isVisible().catch(() => false));

    if (requestToBookVisible) {
      await this.loc.requestToBookButton.click();
      logger.info('[PERSONAL TRAVEL] Clicked Request to Book');
      await this.handleConfirmRoomPopupIfShown();
      await this.page.waitForLoadState('networkidle');
      return 'requestToBook';
    }

    await this.loc.bookNowButton.click();
    logger.info('[PERSONAL TRAVEL] Clicked Book Now');
    await this.handleConfirmRoomPopupIfShown();
    await this.page.waitForLoadState('networkidle');
    return 'bookNow';
  }

  /**
   * Acknowledge the post-CTA modal with OKAY when it is on screen.
   *
   * The legacy test waited for OKAY unconditionally, but the current platform takes Book Now
   * straight to the review page without any acknowledgement. Returns whether it was clicked so
   * the spec can record whether the modal still exists.
   *
   * @returns true when OKAY was on screen and clicked
   */
  async acknowledgeOkayIfShown(): Promise<boolean> {
    const shown = await this.loc.okayButton
      .isVisible({ timeout: TIMEOUTS.optionalContentMs })
      .catch(() => false);
    if (!shown) {
      return false;
    }

    await this.loc.okayButton.click();
    await this.page.waitForLoadState('networkidle');
    logger.info('[PERSONAL TRAVEL] Acknowledged OKAY');
    return true;
  }

  /**
   * Wait for the "Review your Selection" page that the booking CTA lands on. This is where the
   * ported flow stops — COMPLETE BOOKING is deliberately never clicked.
   */
  async waitForReviewSelectionPage(): Promise<void> {
    await this.loc.completeBookingButton.waitFor({
      state: 'visible',
      timeout: TIMEOUTS.detailsReadyMs,
    });
    logger.info(
      `[PERSONAL TRAVEL] On review selection page — stopping before Complete Booking: ${this.page.url()}`
    );
  }

  async isCompleteBookingVisible(): Promise<boolean> {
    return this.loc.completeBookingButton
      .isVisible({ timeout: TIMEOUTS.optionalContentMs })
      .catch(() => false);
  }

  /**
   * Int Personal terminal — COMPLETE BOOKING → payment surface peek ~2s → close (do not pay).
   * Same pattern as Personal Dom/Int flight pay peek.
   */
  async completeBookingPeekPayment(): Promise<void> {
    await this.waitForReviewSelectionPage();
    await clickPayCtaAndPeekPaymentPage(
      this.page,
      this.loc.completeBookingButton,
      'COMPLETE BOOKING'
    );
    logger.info('[PERSONAL TRAVEL] COMPLETE BOOKING peeked + closed — done');
  }

  /** aria-disabled, the disabled attribute, or a `disabled` class on the card itself */
  private async isCardDisabled(index: number): Promise<boolean> {
    const card = this.loc.hotelCards.nth(index);
    if ((await card.getAttribute('aria-disabled').catch(() => null)) === 'true') {
      return true;
    }
    if ((await card.getAttribute('disabled').catch(() => null)) !== null) {
      return true;
    }
    return card.evaluate((el) => el.classList.contains('disabled')).catch(() => false);
  }

  private hasNavigatedToHotel(): boolean {
    const url = this.currentUrl();
    return url.includes('details') || url.includes('hotel');
  }
}
