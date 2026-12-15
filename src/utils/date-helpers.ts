/**
 * Date and Calendar Utilities
 * Provides functions for date formatting, calculation, and calendar interaction
 * Ported and enhanced from hotels automation branch
 */

import { Page } from '@playwright/test';
import logger from './logger';
import { T, PAUSE } from '../config/timeouts';

/**
 * Formats a date to match the calendar format: "Day Mon DD YYYY" (e.g., "Tue Dec 16 2025")
 * @param date - Date object to format
 * @returns Formatted date string
 */
export function formatDateForCalendar(date: Date): string {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayName = days[date.getDay()];
  const monthName = months[date.getMonth()];
  const dayNumber = date.getDate();
  const year = date.getFullYear();
  return `${dayName} ${monthName} ${dayNumber.toString().padStart(2, '0')} ${year}`;
}

/**
 * Calculates dynamic dates for booking (hotel, flight, etc.)
 * @param daysFromToday - Number of days from today for start date (default: 2)
 * @param daysAfterStart - Number of days after start date for end date (default: 3)
 * @returns Object with startDateStr and endDateStr formatted strings
 */
export function calculateBookingDates(
  daysFromToday: number = 2,
  daysAfterStart: number = 3
): { startDateStr: string; endDateStr: string } {
  const today = new Date();
  const startDate = new Date(today);
  startDate.setDate(today.getDate() + daysFromToday);
  const endDate = new Date(startDate);
  endDate.setDate(startDate.getDate() + daysAfterStart);
  
  return {
    startDateStr: formatDateForCalendar(startDate),
    endDateStr: formatDateForCalendar(endDate),
  };
}

/**
 * DayPicker month nav — gold from Playwright Inspector capture (Q2T DateSelect / flight widget):
 *   page.getByRole('button', { name: 'Next Month' })
 *   page.getByRole('button', { name: 'Previous Month' })
 */
export function dayPickerNextMonth(page: Page) {
  return page.getByRole('button', { name: /^Next Month$/i }).first();
}

export function dayPickerPreviousMonth(page: Page) {
  return page.getByRole('button', { name: /^Previous Month$/i }).first();
}

/** Click DayPicker Next Month until gridcell for dateStr is in DOM (+2 / +6 months). */
export async function navigateDayPickerToDate(
  page: Page,
  dateStr: string,
  maxClicks = 24
): Promise<boolean> {
  const yearless = dateStr.replace(/\s+\d{4}$/, '');

  const cellVisible = async (): Promise<boolean> => {
    if ((await page.getByRole('gridcell', { name: dateStr }).count()) > 0) return true;
    if (dateStr.length > 6 && (await page.getByRole('gridcell', { name: yearless }).count()) > 0) {
      return true;
    }
    return false;
  };

  for (let i = 0; i < maxClicks; i++) {
    if (await cellVisible()) {
      return true;
    }

    // Capture gold first; CSS/aria fallbacks for older DayPicker skins
    let next = dayPickerNextMonth(page);
    if (!(await next.isVisible({ timeout: T.probe }).catch(() => false))) {
      next = page
        .locator(
          [
            '.DayPicker-NavButton--next',
            'button.DayPicker-NavButton--next',
            '[aria-label="Next Month"]',
            '[aria-label="Next month"]',
          ].join(', ')
        )
        .first();
    }
    if (!(await next.isVisible({ timeout: T.probe }).catch(() => false))) {
      logger.warn('[DATE_HELPER] Next Month control not visible — stop nav');
      return false;
    }
    await next.click();
    await page.waitForTimeout(PAUSE.tiny);
  }

  return cellVisible();
}

/**
 * If calendar overshot past target month, click Previous Month a few times.
 * Capture: Next Month × N then sometimes Previous Month to land on range.
 */
export async function navigateDayPickerBackToDate(
  page: Page,
  dateStr: string,
  maxClicks = 6
): Promise<boolean> {
  const yearless = dateStr.replace(/\s+\d{4}$/, '');
  for (let i = 0; i < maxClicks; i++) {
    if ((await page.getByRole('gridcell', { name: dateStr }).count()) > 0) return true;
    if (dateStr.length > 6 && (await page.getByRole('gridcell', { name: yearless }).count()) > 0) {
      return true;
    }
    const prev = dayPickerPreviousMonth(page);
    if (!(await prev.isVisible({ timeout: T.probe }).catch(() => false))) {
      return false;
    }
    await prev.click();
    await page.waitForTimeout(PAUSE.tiny);
  }
  return (
    (await page.getByRole('gridcell', { name: dateStr }).count()) > 0 ||
    (await page.getByRole('gridcell', { name: yearless }).count()) > 0
  );
}

/**
 * Select a DayPicker gridcell for `date` (tries full + yearless aria-label).
 * Advances months via Next Month; backs up with Previous Month if overshot.
 */
export async function clickDayPickerDate(page: Page, date: Date, label: string): Promise<string> {
  const full = formatDateForCalendar(date);
  const short = full.replace(/\s+\d{4}$/, '');
  for (const name of [full, short]) {
    let found = await navigateDayPickerToDate(page, name);
    if (!found) {
      found = await navigateDayPickerBackToDate(page, name);
    }
    const cell = page.getByRole('gridcell', { name }).first();
    if ((await cell.count()) === 0) {
      continue;
    }
    const disabled = await cell.getAttribute('aria-disabled').catch(() => null);
    if (disabled === 'true') {
      continue;
    }
    await cell.click();
    await page.waitForTimeout(PAUSE.short);
    logger.info(`[DATE_HELPER] ${label}: ${name}`);
    return name;
  }

  // Fallback: from target month, first enabled cell at/after this day
  for (let i = 0; i < 21; i++) {
    const d = new Date(date);
    d.setDate(date.getDate() + i);
    const full2 = formatDateForCalendar(d);
    const short2 = full2.replace(/\s+\d{4}$/, '');
    for (const name of [full2, short2]) {
      await navigateDayPickerToDate(page, name);
      const cell = page.getByRole('gridcell', { name }).first();
      if ((await cell.count()) === 0) {
        continue;
      }
      if ((await cell.getAttribute('aria-disabled').catch(() => null)) === 'true') {
        continue;
      }
      await cell.click();
      await page.waitForTimeout(PAUSE.short);
      logger.info(`[DATE_HELPER] ${label} (fallback): ${name}`);
      return name;
    }
  }

  throw new Error(`[DATE_HELPER] Could not select ${label} near ${full}`);
}

/**
 * Hotel stay always at +monthsAhead (independent of createRequest trip DateSelect).
 * When org has no trip range, enabled days start "today" — must navigate explicitly.
 */
export async function selectHotelStayMonthsAhead(
  page: Page,
  opts: { monthsAhead: number; nights: number }
): Promise<{ checkIn: string; checkOut: string }> {
  const checkInDate = new Date();
  checkInDate.setHours(0, 0, 0, 0);
  checkInDate.setMonth(checkInDate.getMonth() + opts.monthsAhead);
  const checkOutDate = new Date(checkInDate);
  checkOutDate.setDate(checkInDate.getDate() + Math.max(1, opts.nights));

  const checkIn = await clickDayPickerDate(page, checkInDate, 'hotel check-in');
  const checkOut = await clickDayPickerDate(page, checkOutDate, 'hotel check-out');
  return { checkIn, checkOut };
}

/**
 * Helper function to select next available date in calendar
 * @param page - Playwright page object
 * @param daysOffset - Number of days to look ahead
 * @param isStartDate - Whether this is for start date (true) or end date (false)
 */
async function selectNextAvailableDate(
  page: Page,
  daysOffset: number,
  isStartDate: boolean
): Promise<void> {
  const today = new Date();
  const targetDate = new Date(today);
  targetDate.setDate(today.getDate() + daysOffset);

  // Cover ~2 month trip windows
  for (let i = 0; i < 60; i++) {
    const testDate = new Date(targetDate);
    testDate.setDate(targetDate.getDate() + i);
    const dateStr = formatDateForCalendar(testDate);

    try {
      await navigateDayPickerToDate(page, dateStr);
      const dateLocator = page.getByRole('gridcell', { name: dateStr });
      if ((await dateLocator.count()) === 0) {
        continue;
      }
      const isDisabled = await dateLocator.first().getAttribute('aria-disabled').catch(() => null);
      if (isDisabled !== 'true') {
        await dateLocator.first().click();
        await page.waitForTimeout(PAUSE.short);
        logger.info(`[DATE_HELPER] Selected available date: ${dateStr}`);
        return;
      }
    } catch {
      continue;
    }
  }

  // Fallback: advance months until any enabled DayPicker cell exists
  for (let m = 0; m < 6; m++) {
    const enabled = page.locator(
      '.DayPicker-Day:not(.DayPicker-Day--disabled):not(.DayPicker-Day--outside)'
    );
    if ((await enabled.count()) > 0) {
      await enabled.first().click();
      logger.info(`[DATE_HELPER] Selected first enabled DayPicker cell (fallback, isStart=${isStartDate})`);
      return;
    }
    const next = page.locator('.DayPicker-NavButton--next').first();
    if (await next.isVisible({ timeout: T.probeFast }).catch(() => false)) {
      await next.click();
      await page.waitForTimeout(PAUSE.tiny);
    }
  }

  throw new Error(
    `[DATE_HELPER] No available calendar date found near offset=${daysOffset} (isStart=${isStartDate})`
  );
}

/**
 * Closes the calendar popup/modal if it's still open
 * @param page - Playwright page object
 */
async function closeCalendar(page: Page): Promise<void> {
  try {
    // Wait a bit for any animations after date selection
    await page.waitForTimeout(PAUSE.medium);
    
    // Strategy 1: Look for "Confirm date selection" button
    try {
      const confirmButton = page.getByRole("button", { name: /Confirm date selection/i });
      const isVisible = await confirmButton.isVisible({ timeout: T.probeLong }).catch(() => false);
      
      if (isVisible) {
        await confirmButton.click();
        await page.waitForTimeout(PAUSE.medium);
        
        const stillVisible = await confirmButton.isVisible({ timeout: T.probe }).catch(() => false);
        if (!stillVisible) {
          logger.info('[DATE_HELPER] Closed calendar using Confirm date selection button');
          return;
        }
      }
    } catch (error) {
      // Continue to next strategy
    }
    
    // Strategy 2: Look for button with text "Done"
    try {
      const doneButton = page.getByRole("button", { name: /^Done$/i });
      const isVisible = await doneButton.isVisible({ timeout: T.probe }).catch(() => false);
      
      if (isVisible) {
        await doneButton.click();
        await page.waitForTimeout(PAUSE.medium);
        logger.info('[DATE_HELPER] Closed calendar using Done button');
        return;
      }
    } catch (error) {
      // Continue to next strategy
    }
    
    // Strategy 3: Look for calendar container and find Done/Confirm button
    try {
      const calendarContainer = page.locator('[role="dialog"], .calendar, [class*="calendar" i], [class*="datepicker" i]');
      const containerExists = await calendarContainer.count();
      
      if (containerExists > 0) {
        const isContainerVisible = await calendarContainer.first().isVisible({ timeout: T.probe }).catch(() => false);
        
        if (isContainerVisible) {
          const doneButtonInCalendar = calendarContainer.locator('button:has-text("Done"), button:has-text("Confirm")');
          const doneExists = await doneButtonInCalendar.count();
          
          if (doneExists > 0) {
            await doneButtonInCalendar.first().click();
            await page.waitForTimeout(PAUSE.medium);
            logger.info('[DATE_HELPER] Closed calendar using Done button in calendar container');
            return;
          }
        }
      }
    } catch (error) {
      // Continue to next strategy
    }
    
    // Strategy 4: Press Escape key as fallback
    try {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(PAUSE.medium);
      
      const calendarStillOpen = await page.locator('[role="dialog"]').isVisible({ timeout: T.probeFast }).catch(() => false);
      if (!calendarStillOpen) {
        logger.info('[DATE_HELPER] Closed calendar using Escape key');
        return;
      }
    } catch (error) {
      // Continue
    }
    
    // Strategy 5: Click outside the calendar (on backdrop/overlay)
    try {
      const calendar = page.locator('[role="dialog"]');
      const exists = await calendar.count();
      
      if (exists > 0) {
        const isVisible = await calendar.first().isVisible().catch(() => false);
        if (isVisible) {
          const box = await calendar.first().boundingBox();
          if (box) {
            // Click to the left of the calendar
            await page.mouse.click(box.x - 10, box.y + box.height / 2);
            await page.waitForTimeout(PAUSE.medium);
            logger.info('[DATE_HELPER] Closed calendar by clicking outside');
            return;
          }
        }
      }
    } catch (error) {
      // Continue
    }
    
    logger.info('[DATE_HELPER] Calendar closing attempted - may already be closed or not found');
  } catch (error) {
    logger.warn(`[DATE_HELPER] Error closing calendar (may already be closed): ${error}`);
  }
}

/**
 * Selects dates in the calendar by finding available dates
 * This function will try to find and click dates that are not disabled
 * @param page - Playwright page object
 * @param daysFromToday - Number of days from today for start date (default: 2)
 * @param daysAfterStart - Number of days after start date for end date (default: 3)
 * @param autoClose - Whether to automatically close the calendar after selection (default: true)
 */
export async function selectCalendarDates(
  page: Page,
  daysFromToday: number = 2,
  daysAfterStart: number = 3,
  autoClose: boolean = true
): Promise<void> {
  const { startDateStr, endDateStr } = calculateBookingDates(daysFromToday, daysAfterStart);
  
  logger.info(`[DATE_HELPER] Selecting dates: ${startDateStr} to ${endDateStr}`);
  
  // Wait for calendar to be visible
  await page.waitForTimeout(PAUSE.medium);
  
  // Try to find and click start date (navigate months if needed)
  try {
    await navigateDayPickerToDate(page, startDateStr);
    const startLocator = page.getByRole("gridcell", { name: startDateStr });
    const startExists = await startLocator.count();
    
    if (startExists > 0) {
      const isDisabled = await startLocator.first().getAttribute('aria-disabled').catch(() => null);
      if (isDisabled !== 'true') {
        await startLocator.first().click();
        await page.waitForTimeout(PAUSE.short);
        logger.info(`[DATE_HELPER] Selected start date: ${startDateStr}`);
      } else {
        // If date is disabled, find next available date
        logger.warn(`[DATE_HELPER] Start date ${startDateStr} is disabled, finding next available`);
        await selectNextAvailableDate(page, daysFromToday, true);
      }
    } else {
      // If date not found, try to find next available date
      logger.warn(`[DATE_HELPER] Start date ${startDateStr} not found, finding next available`);
      await selectNextAvailableDate(page, daysFromToday, true);
    }
  } catch (error) {
    logger.warn(`[DATE_HELPER] Error selecting start date: ${startDateStr}, trying fallback`);
    await selectNextAvailableDate(page, daysFromToday, true);
  }
  
  // Wait a bit before selecting end date
  await page.waitForTimeout(PAUSE.medium);
  
  // Try to find and click end date (navigate months if needed)
  try {
    await navigateDayPickerToDate(page, endDateStr);
    const endLocator = page.getByRole("gridcell", { name: endDateStr });
    const endExists = await endLocator.count();
    
    if (endExists > 0) {
      const isDisabled = await endLocator.first().getAttribute('aria-disabled').catch(() => null);
      if (isDisabled !== 'true') {
        await endLocator.first().click();
        await page.waitForTimeout(PAUSE.medium); // Wait longer after selecting end date
        logger.info(`[DATE_HELPER] Selected end date: ${endDateStr}`);
      } else {
        // If date is disabled, find next available date after start
        logger.warn(`[DATE_HELPER] End date ${endDateStr} is disabled, finding next available`);
        await selectNextAvailableDate(page, daysAfterStart, false);
      }
    } else {
      // If date not found, try to find next available date
      logger.warn(`[DATE_HELPER] End date ${endDateStr} not found, finding next available`);
      await selectNextAvailableDate(page, daysAfterStart, false);
    }
  } catch (error) {
    logger.warn(`[DATE_HELPER] Error selecting end date: ${endDateStr}, trying fallback`);
    await selectNextAvailableDate(page, daysAfterStart, false);
  }
  
  // Wait a bit more to ensure both dates are selected and calendar is ready
  await page.waitForTimeout(PAUSE.short);
  
  // Close the calendar if autoClose is enabled
  if (autoClose) {
    await closeCalendar(page);
  }
  
  logger.info('[DATE_HELPER] Date selection completed');
}

/**
 * Get future date in ISO format (YYYY-MM-DD) — local timezone (not UTC shift)
 * @param daysFromNow - Number of days from today
 * @returns ISO formatted date string
 */
export function getFutureDate(daysFromNow: number = 7): string {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  return toLocalIsoDate(date);
}

/** Local YYYY-MM-DD (avoids toISOString UTC day-shift in IST). */
export function toLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Parse YYYY-MM-DD as local midnight (not UTC). */
export function parseLocalIsoDate(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) {
    const fallback = new Date(iso);
    fallback.setHours(0, 0, 0, 0);
    return fallback;
  }
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Hotel createRequest trip: start = today + N calendar months; end = start + windowDays. */
export function getHotelTripRangeIso(opts: {
  monthsAhead: number;
  windowDays: number;
}): { startIso: string; endIso: string; start: Date; end: Date } {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setMonth(start.getMonth() + opts.monthsAhead);
  const end = new Date(start);
  end.setDate(start.getDate() + opts.windowDays);
  return {
    start,
    end,
    startIso: toLocalIsoDate(start),
    endIso: toLocalIsoDate(end),
  };
}

/**
 * Get past date in ISO format (YYYY-MM-DD)
 * @param daysAgo - Number of days ago
 * @returns ISO formatted date string
 */
export function getPastDate(daysAgo: number = 7): string {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  return date.toISOString().split('T')[0];
}


