/**
 * Hotel Widget Page Object
 * Codegen + capture truth (UAT):
 * - CITY → Enter City → "Delhi, Delhi"
 * - +ADD CHECK-IN DATE → enabled gridcells (dynamic future)
 * - +ADD CHECK-IN/OUT TIME → SET TIME (defaults OK)
 * - Search Accommodation
 */

import { Locator, Page } from '@playwright/test';
import { FUNNEL_DOM_HOTEL_SANITY } from '../config/funnel-test-data';
import { createHotelWidgetLocators } from '../config/funnel-locators';
import { selectHotelStayMonthsAhead } from '../utils/date-helpers';
import { dismissDuplicateRequestModalIfShown } from '../utils/modal-handlers';
import logger from '../utils/logger';
import { T, PAUSE } from '../config/timeouts';

export class HotelWidgetPage {
  private readonly loc: ReturnType<typeof createHotelWidgetLocators>;

  constructor(private readonly page: Page) {
    this.loc = createHotelWidgetLocators(page);
  }

  async waitForWidgetVisible(): Promise<void> {
    await dismissDuplicateRequestModalIfShown(this.page, T.probe);
    await this.loc.widgetWrap.waitFor({ state: 'visible', timeout: T.element });
    logger.info('[HOTEL WIDGET] Widget visible');
  }

  async selectCity(searchTerm: string, optionText?: string): Promise<void> {
    const optionLabel = optionText ?? FUNNEL_DOM_HOTEL_SANITY.city.optionText;
    await this.loc.cityField.scrollIntoViewIfNeeded();
    await this.loc.cityField.click();
    await this.page.waitForTimeout(PAUSE.short);

    const input = this.loc.autocompleteInput;
    await input.waitFor({ state: 'visible', timeout: T.element });
    await input.clear();
    await input.fill(searchTerm);
    await this.page.waitForTimeout(PAUSE.long);

    const byExact = this.page.getByText(optionLabel, { exact: true }).first();
    if (await byExact.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await byExact.click();
    } else {
      const option = this.loc.autocompleteOptionByCity(searchTerm);
      await option.waitFor({ state: 'visible', timeout: T.element });
      await option.click();
    }
    await this.page.waitForTimeout(PAUSE.short);
    logger.info(`[HOTEL WIDGET] Selected city: ${searchTerm} (${optionLabel})`);
  }

  /**
   * Always pick check-in/out at +monthsAhead (default 2), independent of createRequest DateSelect.
   * When org has no trip range, first enabled cell = this month — that path is wrong; do not use it.
   */
  async selectCheckInAndCheckOutFromEnabledCalendar(): Promise<void> {
    if (await this.loc.addCheckInDate.isVisible({ timeout: T.probe }).catch(() => false)) {
      await this.loc.addCheckInDate.click();
    } else {
      await this.loc.checkInBlock.click();
    }
    await this.page.waitForTimeout(PAUSE.short);

    const { monthsAhead, minNights } = FUNNEL_DOM_HOTEL_SANITY.hotelStay;
    const { checkIn, checkOut } = await selectHotelStayMonthsAhead(this.page, {
      monthsAhead,
      nights: minNights,
    });

    if (await this.loc.calendarDone.isVisible({ timeout: T.probe }).catch(() => false)) {
      await this.loc.calendarDone.click();
    } else {
      await this.page.keyboard.press('Escape').catch(() => {});
    }
    await this.page.waitForTimeout(PAUSE.short);
    logger.info(
      `[HOTEL WIDGET] Hotel stay +${monthsAhead}mo (not first-enabled/this-month): ` +
        `check-in=${checkIn}, check-out=${checkOut}`
    );
  }

  /**
   * Codegen: click +ADD CHECK-IN TIME → SET TIME (default HH/MM/AM OK).
   * Optional preferredTime still supports scroll columns when not "default".
   */
  async fillCheckInOutTimesIfRequired(
    checkInTime: string = FUNNEL_DOM_HOTEL_SANITY.checkInTime,
    checkOutTime: string = FUNNEL_DOM_HOTEL_SANITY.checkOutTime
  ): Promise<void> {
    if (!(await this.loc.addCheckInTime.isVisible({ timeout: T.probe }).catch(() => false))) {
      logger.info('[HOTEL WIDGET] Check-in time not required for this org');
      return;
    }

    await this.pickTimeFromPrompt(this.loc.addCheckInTime, checkInTime, 'check-in');
    if (await this.loc.addCheckOutTime.isVisible({ timeout: T.probe }).catch(() => false)) {
      await this.pickTimeFromPrompt(this.loc.addCheckOutTime, checkOutTime, 'check-out');
    }

    const errors = await this.loc.widgetWrap.locator('.fieldError').allTextContents();
    const timeErrors = errors.filter((e) => /please select|time/i.test(e));
    if (timeErrors.length > 0) {
      throw new Error(`Hotel time validation failed: ${timeErrors.join('; ')}`);
    }
  }

  private async pickTimeFromPrompt(
    prompt: Locator,
    preferredTime: string,
    label: string
  ): Promise<void> {
    await prompt.scrollIntoViewIfNeeded();
    await prompt.click();
    await this.page.waitForTimeout(PAUSE.medium);

    if (await this.loc.setTimeButton.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      // Codegen path: accept defaults unless a specific clock time was requested
      if (preferredTime && preferredTime !== 'default' && !/^default$/i.test(preferredTime)) {
        await this.pickSetTimeScrollColumns(preferredTime);
      }
      await this.loc.setTimeButton.click();
      await this.page.waitForTimeout(PAUSE.short);
      logger.info(`[HOTEL WIDGET] ${label} time via SET TIME (preferred=${preferredTime})`);
      return;
    }

    if (await this.loc.timePickerWrap.isVisible({ timeout: T.probe }).catch(() => false)) {
      const slots = this.loc.timePickerWrap.locator('ul.timeSlots li');
      if (await slots.first().isVisible({ timeout: T.probe }).catch(() => false)) {
        await slots.first().click();
        logger.info(`[HOTEL WIDGET] ${label} time via timePickerWrap`);
        return;
      }
    }

    if (await this.loc.timeSlots.first().isVisible({ timeout: T.probe }).catch(() => false)) {
      await this.loc.timeSlots.first().click();
      logger.info(`[HOTEL WIDGET] ${label} time via timeSlots list`);
      return;
    }

    if (!(await prompt.isVisible({ timeout: T.probe }).catch(() => false))) {
      logger.info(`[HOTEL WIDGET] ${label} time prompt cleared — assuming auto-filled`);
      return;
    }

    throw new Error(
      `Hotel ${label} time picker opened but no selectable option found (SET TIME / timeSlots)`
    );
  }

  private async pickSetTimeScrollColumns(preferredTime: string): Promise<void> {
    const match = preferredTime.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
    if (!match) {
      return;
    }
    const hourNum = parseInt(match[1], 10);
    const hourPadded = String(hourNum).padStart(2, '0');
    const minute = match[2];
    const ampm = match[3].toUpperCase();

    const clickLi = async (label: 'HH' | 'MM' | 'AM/PM', value: string, alt?: string) => {
      const labelNode = this.loc.widgetWrap.getByText(label, { exact: true }).first();
      const col = labelNode.locator('xpath=following-sibling::*[1]');
      const li = col.getByRole('listitem').filter({ hasText: new RegExp(`^${value}$`) }).first();
      if ((await li.count()) > 0) {
        await li.click({ force: true });
        return;
      }
      if (alt) {
        await col
          .getByRole('listitem')
          .filter({ hasText: new RegExp(`^${alt}$`) })
          .first()
          .click({ force: true });
      }
    };

    await clickLi('HH', hourPadded, String(hourNum));
    await clickLi('MM', minute);
    await clickLi('AM/PM', ampm);
  }

  async clickSearchAccommodation(): Promise<void> {
    await dismissDuplicateRequestModalIfShown(this.page, T.probe);

    // Wait for Search|Add Accommodation. If that misses, probe any addSerBtn and throw a clear
    // label error — avoid generic locator.waitFor timeouts that hid the "Add Accommodation" rename.
    const cta = this.loc.searchAccommodation;
    const visible = await cta.isVisible({ timeout: T.element }).catch(() => false);
    if (!visible) {
      const anyBtn = this.page.locator('button.addSerBtn').first();
      const anyVisible = await anyBtn.isVisible({ timeout: T.probeLong }).catch(() => false);
      if (anyVisible) {
        const raw = ((await anyBtn.textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
        throw new Error(
          `Hotel Accommodation CTA not recognized. Expected "Search Accommodation" or "Add Accommodation", got: "${raw || '(empty)'}"`
        );
      }
      throw new Error(
        'Hotel Accommodation CTA missing — no button.addSerBtn with "Search Accommodation" or "Add Accommodation" on createRequest widget'
      );
    }

    const label = ((await cta.textContent().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    await cta.click();
    logger.info(`[HOTEL WIDGET] Clicked Accommodation CTA: "${label}"`);
    // Capture codegen: Search/Add → save → createRequest?requestId=… → OKAY → then funnel listing
    await dismissDuplicateRequestModalIfShown(this.page, T.probeLong);
  }

  async waitForRedirectLoader(): Promise<void> {
    await this.loc.redirectLoaderText.waitFor({ state: 'visible', timeout: T.probeLong }).catch(() => null);
    const deadline = Date.now() + T.page;
    while (Date.now() < deadline) {
      await dismissDuplicateRequestModalIfShown(this.page, 400);
      const loaderVisible = await this.loc.redirectLoaderText
        .isVisible({ timeout: T.probeFast })
        .catch(() => false);
      if (!loaderVisible) {
        break;
      }
      await this.page.waitForTimeout(PAUSE.tiny);
    }
    // Modal can appear after loader hides, before /funnel/hotels/listing
    await dismissDuplicateRequestModalIfShown(this.page, T.probeLong);
  }

  async fillSearchCriteria(city: string = FUNNEL_DOM_HOTEL_SANITY.city.search): Promise<void> {
    await this.selectCity(city, FUNNEL_DOM_HOTEL_SANITY.city.optionText);
    await this.selectCheckInAndCheckOutFromEnabledCalendar();
    await this.fillCheckInOutTimesIfRequired();
  }
}
