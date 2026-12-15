/**
 * Flight Widget Page Object
 * Locators: config/funnel-locators.ts (source: funnel-source-map.ts)
 *
 * Calendar (Inspector capture):
 *   +ADD DEPARTURE DATE → getByRole('button', { name: 'Next Month' }) × N
 *   → getByRole('gridcell', { name: 'Mon Mar 08' })
 *
 * Trip-range rule:
 *   - Trip Start/End set on createRequest → Add Services calendar opens inside that range
 *   - No trip range → navigate months here only
 */

import { Page } from '@playwright/test';
import { createFlightWidgetLocators } from '../config/funnel-locators';
import { clickDayPickerDate, parseLocalIsoDate } from '../utils/date-helpers';
import logger from '../utils/logger';
import { T, PAUSE } from '../config/timeouts';

export type FlightDepartureDateOpts = {
  /**
   * True when createRequest Trip Start/End was filled.
   * Calendar is constrained to trip window — still Next Month until cell visible.
   */
  tripRangeWasSet?: boolean;
};

export class FlightWidgetPage {
  private readonly loc: ReturnType<typeof createFlightWidgetLocators>;

  constructor(private readonly page: Page) {
    this.loc = createFlightWidgetLocators(page);
  }

  async waitForWidgetVisible(): Promise<void> {
    await this.loc.widgetWrap.waitFor({ state: 'visible', timeout: T.element });
    logger.info('[FLIGHT WIDGET] Widget visible');
  }

  async selectOneWayTab(): Promise<void> {
    if (await this.loc.oneWayTab.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await this.loc.oneWayTab.click();
      await this.page.waitForTimeout(PAUSE.tiny);
      logger.info('[FLIGHT WIDGET] Selected ONE WAY tab');
    }
  }

  async selectRoundTripTab(): Promise<void> {
    if (await this.loc.roundTripTab.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await this.loc.roundTripTab.click();
      await this.page.waitForTimeout(PAUSE.tiny);
      logger.info('[FLIGHT WIDGET] Selected ROUND TRIP tab');
    } else {
      logger.info('[FLIGHT WIDGET] ROUND TRIP tab not shown — assuming default RT');
    }
  }

  async selectAirport(field: 'from' | 'to', searchTerm: string, airportCode: string): Promise<void> {
    const targetField = this.loc.placeField(field);
    await targetField.scrollIntoViewIfNeeded();
    await targetField.click();
    await this.page.waitForTimeout(PAUSE.short);

    const input = this.loc.autocompleteInput;
    await input.waitFor({ state: 'visible', timeout: T.element });
    await input.clear();
    await input.fill(searchTerm);
    await this.page.waitForTimeout(PAUSE.long);

    const option = this.loc.autocompleteOptionByCode(airportCode);
    await option.waitFor({ state: 'visible', timeout: T.element });
    await option.click();
    await this.page.waitForTimeout(PAUSE.short);

    await this.loc.placeFieldCode(targetField, airportCode).waitFor({
      state: 'visible',
      timeout: T.element,
    });
    logger.info(`[FLIGHT WIDGET] Selected ${field} airport: ${airportCode}`);
  }

  /**
   * Open +ADD DEPARTURE DATE, Next Month until target, click gridcell.
   * When tripRangeWasSet, calendar may already sit in trip window — still nav if needed.
   */
  async selectDepartureDateDaysFromToday(
    daysFromToday: number,
    opts: FlightDepartureDateOpts = {}
  ): Promise<void> {
    const targetDate = new Date();
    targetDate.setHours(0, 0, 0, 0);
    targetDate.setDate(targetDate.getDate() + daysFromToday);
    await this.selectDepartureDate(targetDate, opts);
  }

  async selectDepartureDate(targetDate: Date, opts: FlightDepartureDateOpts = {}): Promise<void> {
    if (await this.loc.addDepartureDate.isVisible({ timeout: T.probe }).catch(() => false)) {
      await this.loc.addDepartureDate.click();
    } else {
      await this.loc.departureBlock.click();
    }
    await this.page.waitForTimeout(PAUSE.short);

    if (opts.tripRangeWasSet) {
      logger.info(
        '[FLIGHT WIDGET] Trip range was set on createRequest — picking departure inside that window (Next Month / gridcell)'
      );
    } else {
      logger.info(
        '[FLIGHT WIDGET] No trip range on createRequest — navigating Add Services calendar with Next Month'
      );
    }

    const dateStr = await clickDayPickerDate(this.page, targetDate, 'flight departure');

    if (await this.loc.calendarDone.isVisible({ timeout: T.probe }).catch(() => false)) {
      await this.loc.calendarDone.click();
      await this.page.waitForTimeout(PAUSE.short);
    } else {
      await this.page.keyboard.press('Escape').catch(() => {});
      await this.page.waitForTimeout(PAUSE.tiny);
    }

    logger.info(`[FLIGHT WIDGET] Selected departure date: ${dateStr}`);
  }

  /**
   * Round-trip: +ADD DEPARTURE DATE → depart gridcell → return gridcell (RT widget on prod often has separate return CTA).
   */
  async selectRoundTripDates(
    departureDate: Date,
    returnDate: Date,
    opts: FlightDepartureDateOpts = {}
  ): Promise<void> {
    if (await this.loc.addDepartureDate.isVisible({ timeout: T.probe }).catch(() => false)) {
      await this.loc.addDepartureDate.click();
    } else {
      await this.loc.departureBlock.click();
    }
    await this.page.waitForTimeout(PAUSE.short);

    if (opts.tripRangeWasSet) {
      logger.info('[FLIGHT WIDGET] RT dates inside createRequest trip range');
    } else {
      logger.info('[FLIGHT WIDGET] RT dates — Next Month navigation on widget calendar');
    }

    const depStr = await clickDayPickerDate(this.page, departureDate, 'flight RT departure');
    const retStr = await clickDayPickerDate(this.page, returnDate, 'flight RT return');

    if (await this.loc.calendarDone.isVisible({ timeout: T.probe }).catch(() => false)) {
      await this.loc.calendarDone.click();
      await this.page.waitForTimeout(PAUSE.short);
    } else {
      await this.page.keyboard.press('Escape').catch(() => {});
      await this.page.waitForTimeout(PAUSE.tiny);
    }

    logger.info(`[FLIGHT WIDGET] Selected RT dates: ${depStr} → ${retStr}`);
  }

  /** Convenience: ISO YYYY-MM-DD local */
  async selectDepartureDateIso(isoDate: string, opts: FlightDepartureDateOpts = {}): Promise<void> {
    await this.selectDepartureDate(parseLocalIsoDate(isoDate), opts);
  }

  async clickSearchFlights(): Promise<void> {
    await this.loc.searchFlights.waitFor({ state: 'visible', timeout: T.element });
    const label = await this.loc.searchFlights.textContent();
    if (!label?.toLowerCase().includes('search flights')) {
      throw new Error(
        `Expected "Search Flights" CTA (selectNeeded=true) but got: "${label?.trim()}"`
      );
    }
    await this.loc.searchFlights.click();
    logger.info('[FLIGHT WIDGET] Clicked Search Flights');
  }

  async waitForSearchComplete(): Promise<void> {
    await this.loc.searchLoader.waitFor({ state: 'hidden', timeout: T.page }).catch(() => null);
  }
}
