/**
 * MMT Personal Travel → Flights (INT + DOM) — entry + search widget.
 * Listing/review reuse FlightFunnelListingPage.
 */

import { Page, expect } from '@playwright/test';
import {
  createPersonalTravelFlightLocators,
  PersonalTravelFlightLocators,
} from '../config/funnel-locators';
import {
  FUNNEL_PERSONAL_INT_FLIGHT,
  FUNNEL_PERSONAL_DOM_FLIGHT,
  FUNNEL_HOTEL_CONTENT_SUITE,
} from '../config/funnel-test-data';
import { clickDayPickerDate } from '../utils/date-helpers';
import { DashboardPage } from './dashboard.page';
import logger from '../utils/logger';
import { T, PAUSE } from '../config/timeouts';

const INT = FUNNEL_PERSONAL_INT_FLIGHT;
const DOM = FUNNEL_PERSONAL_DOM_FLIGHT;
const TIMEOUTS = FUNNEL_HOTEL_CONTENT_SUITE.timeouts;

export class PersonalTravelFlightPage {
  private readonly loc: PersonalTravelFlightLocators;

  constructor(private readonly page: Page) {
    this.loc = createPersonalTravelFlightLocators(page);
  }

  currentUrl(): string {
    return this.page.url();
  }

  /** PERSONAL TRAVEL → Flights → Start booking */
  async openFlightBookingWidget(): Promise<void> {
    const dashboard = new DashboardPage(this.page);
    await dashboard.clickPersonalTravel();
    logger.info('[PERSONAL FLIGHT] Opened Personal Travel');

    if (await this.loc.flightsTab.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await this.loc.flightsTab.click();
      logger.info('[PERSONAL FLIGHT] Opened Flights tab');
    }

    await this.loc.startBookingButton.waitFor({
      state: 'visible',
      timeout: TIMEOUTS.contentVisibleMs,
    });
    await this.loc.startBookingButton.click();
    await this.page.waitForLoadState('domcontentloaded');
    logger.info('[PERSONAL FLIGHT] Clicked Start booking');
  }

  async selectInternationalOneWay(): Promise<void> {
    await this.loc.internationalTab.click();
    logger.info('[PERSONAL FLIGHT] INTERNATIONAL');
    await this.loc.oneWayTab.click();
    logger.info('[PERSONAL FLIGHT] ONE WAY');
  }

  async selectDomesticRoundTrip(): Promise<void> {
    if (await this.loc.domesticTab.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await this.loc.domesticTab.click();
      logger.info('[PERSONAL FLIGHT] DOMESTIC');
    }
    if (await this.loc.roundTripTab.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await this.loc.roundTripTab.click();
      logger.info('[PERSONAL FLIGHT] ROUND TRIP');
    } else {
      // Default widget is often already ROUND TRIP for domestic
      logger.info('[PERSONAL FLIGHT] ROUND TRIP tab not shown — assuming default RT');
    }
  }

  async fillRoute(
    fromSearch: string = INT.route.from.search,
    fromCode: string = INT.route.from.code,
    toSearch: string = INT.route.to.search,
    toCode: string = INT.route.to.code
  ): Promise<void> {
    const fromClick = (await this.loc.fromField.isVisible({ timeout: T.probe }).catch(() => false))
      ? this.loc.fromField
      : this.loc.fromFieldAlt;
    await fromClick.click();
    await this.loc.fromInput.fill(fromCode.toLowerCase());
    await this.loc
      .cityOptionByText(new RegExp(fromSearch, 'i'))
      .waitFor({ state: 'visible', timeout: T.element });
    await this.loc.cityOptionByText(new RegExp(fromSearch, 'i')).click();
    logger.info(`[PERSONAL FLIGHT] FROM ${fromCode} (${fromSearch})`);

    const toClick = (await this.loc.toField.isVisible({ timeout: T.probe }).catch(() => false))
      ? this.loc.toField
      : this.loc.toFieldAlt;
    await toClick.click();
    await this.loc.toInput.fill(toCode.toLowerCase());
    // Prefer exact city match when possible (Bengaluru vs Bengaluru Airport etc.)
    const exact = this.page.getByText(toSearch, { exact: true }).first();
    if (await exact.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await exact.click();
    } else {
      await this.loc
        .cityOptionByText(new RegExp(toSearch, 'i'))
        .waitFor({ state: 'visible', timeout: T.element });
      await this.loc.cityOptionByText(new RegExp(toSearch, 'i')).click();
    }
    logger.info(`[PERSONAL FLIGHT] TO ${toCode} (${toSearch})`);
  }

  async fillDomesticRoute(): Promise<void> {
    await this.fillRoute(
      DOM.route.from.search,
      DOM.route.from.code,
      DOM.route.to.search,
      DOM.route.to.code
    );
  }

  /**
   * Official prod-style inventory date: today + monthsAhead (default 6).
   * DayPicker navigates months via clickDayPickerDate.
   */
  async selectDepartureMonthsAhead(monthsAhead: number = INT.monthsAhead): Promise<void> {
    if (await this.loc.addDepartureDate.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await this.loc.addDepartureDate.click();
    }
    const date = new Date();
    date.setMonth(date.getMonth() + monthsAhead);
    logger.info(
      `[PERSONAL FLIGHT] Departure +${monthsAhead} months → ${date.toISOString().slice(0, 10)}`
    );
    await clickDayPickerDate(this.page, date, 'personal departure');
  }

  /**
   * Round-trip range: depart +monthsAhead, return +monthsAhead + tripNights.
   * Same DayPicker helper as INT / hotel stay.
   */
  async selectRoundTripMonthsAhead(
    monthsAhead: number = DOM.monthsAhead,
    tripNights: number = DOM.tripNights
  ): Promise<void> {
    if (await this.loc.addDepartureDate.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await this.loc.addDepartureDate.click();
    }
    const depart = new Date();
    depart.setMonth(depart.getMonth() + monthsAhead);
    const ret = new Date(depart);
    ret.setDate(ret.getDate() + tripNights);
    logger.info(
      `[PERSONAL FLIGHT] RT +${monthsAhead}mo / +${tripNights}n → ${depart.toISOString().slice(0, 10)} → ${ret.toISOString().slice(0, 10)}`
    );
    await clickDayPickerDate(this.page, depart, 'personal DOM departure');
    await clickDayPickerDate(this.page, ret, 'personal DOM return');
  }

  /**
   * Traveller & Class popover → Adults chip → APPLY (closes popover).
   * Screenshot: APPLY sits in popover; SEARCH FLIGHT is blocked until APPLY.
   */
  async setAdultTravellers(adults: number = DOM.adults): Promise<void> {
    await this.loc.travellerAndClass.click();
    const apply = this.loc.travellerApply;
    await apply.waitFor({ state: 'visible', timeout: T.element });
    logger.info('[PERSONAL FLIGHT] Traveller & Class popover open');

    const chip = this.loc.adultCountChip(adults);
    if (await chip.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await chip.click();
      logger.info(`[PERSONAL FLIGHT] Adults chip=${adults}`);
    } else {
      // Already selected (e.g. 1 highlighted) — still must APPLY to close
      logger.info(`[PERSONAL FLIGHT] Adults chip ${adults} not clickable — assume selected`);
    }

    await apply.click();
    // Wait until popover closes so SEARCH FLIGHT is not obscured
    await apply.waitFor({ state: 'hidden', timeout: T.element }).catch(async () => {
      // Some builds keep APPLY in DOM but detached — try Escape / re-click SEARCH area
      await this.page.keyboard.press('Escape').catch(() => null);
    });
    await this.page.waitForTimeout(PAUSE.tiny);
    logger.info('[PERSONAL FLIGHT] APPLY clicked — popover should be closed');
  }

  async searchFlights(): Promise<void> {
    // If Traveller popover still open, APPLY first (codegen order: APPLY → SEARCH)
    const apply = this.loc.travellerApply;
    if (await apply.isVisible({ timeout: T.probe }).catch(() => false)) {
      logger.warn('[PERSONAL FLIGHT] APPLY still visible — clicking before SEARCH');
      await apply.click();
      await apply.waitFor({ state: 'hidden', timeout: T.element }).catch(() => null);
    }

    const search = this.loc.searchFlightButton;
    await search.waitFor({ state: 'visible', timeout: TIMEOUTS.contentVisibleMs });
    await search.scrollIntoViewIfNeeded().catch(() => null);
    await search.click({ force: false });
    logger.info('[PERSONAL FLIGHT] SEARCH FLIGHT(S) clicked');
  }

  /**
   * Wait for listing after SEARCH.
   * INT personal → `/funnel/flights/listing?bookingType=PERSONAL`
   * DOM personal → often `lob.../flight/search?...` (screenshot)
   */
  async waitForPersonalListing(timeoutMs = T.slow): Promise<void> {
    await this.page.waitForURL(
      /\/funnel\/flights\/listing|\/flight\/search/i,
      { timeout: timeoutMs }
    );
    const url = this.page.url();
    expect(url, 'Personal listing URL').toMatch(
      /bookingType=PERSONAL|\/flight\/search|\/funnel\/flights\/listing/i
    );
    await this.page
      .getByRole('button', { name: /^(VIEW FARES|SELECT|PROCEED)$/i })
      .first()
      .waitFor({ state: 'visible', timeout: timeoutMs });
    logger.info(`[PERSONAL FLIGHT] Listing ready: ${url.slice(0, 160)}`);
  }
}
