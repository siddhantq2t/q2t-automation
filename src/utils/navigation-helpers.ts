/**
 * Navigation Helpers
 * Provides reusable navigation flows for common user journeys
 * Ported and enhanced from hotels automation branch
 */

import { Page } from '@playwright/test';
import { ROUTES } from '../config/constants';
import { selectCalendarDates } from './date-helpers';
import { handleConfirmationDialog } from './modal-handlers';
import logger from './logger';

/**
 * Navigate to service search page (hotel, flight, etc.)
 * @param page - Playwright page object
 * @param serviceType - Type of service ('hotel', 'flight', 'cab', etc.)
 * @param city - City name for search
 * @param daysFromToday - Days from today for start date
 * @param daysAfterStart - Days after start for end date
 */
export async function navigateToServiceSearch(
  page: Page,
  serviceType: 'hotel' | 'flight' | 'cab' | 'train' | 'bus',
  city: string,
  daysFromToday: number = 2,
  daysAfterStart: number = 3
): Promise<void> {
  logger.info(`[NAVIGATION] Navigating to ${serviceType} search for ${city}`);
  
  // Navigate to create request page
  await page.goto(ROUTES.CREATE_REQUEST);
  await page.waitForLoadState('networkidle');
  
  // Click on the appropriate service tab
  const tabSelectors: Record<string, string> = {
    hotel: '#accommodation-tab',
    flight: '#air-tab',
    cab: '#cab-tab',
    train: '#rail-tab',
    bus: '#bus-tab',
  };
  
  const tabSelector = tabSelectors[serviceType];
  if (tabSelector) {
    await page.locator(tabSelector).click();
    await page.waitForTimeout(500);
  }
  
  // For hotel: select city
  if (serviceType === 'hotel') {
    await page.getByRole("paragraph").filter({ hasText: "CITY" }).click();
    await page.getByRole("textbox", { name: "Enter City" }).fill(city);
    await page.getByText(`${city},`, { exact: false }).first().click();
    await page.waitForTimeout(500);
    
    // Add check-in date
    await page.getByText("+ADD CHECK-IN DATE").click();
    await selectCalendarDates(page, daysFromToday, daysAfterStart);
  }
  
  // For flight: select from/to cities
  if (serviceType === 'flight') {
    // Implementation for flight search
    logger.info('[NAVIGATION] Flight search navigation not yet implemented');
  }
  
  // Click search button
  const searchButtonText: Record<string, string | RegExp> = {
    hotel: /(Search|Add)\s+Accommodation/i,
    flight: 'Search Flights',
    cab: 'Search Cabs',
    train: 'Search Trains',
    bus: 'Search Buses',
  };
  
  const buttonText = searchButtonText[serviceType];
  if (buttonText) {
    await page.getByRole("button", { name: buttonText }).waitFor({ state: 'visible' });
    await page.getByRole("button", { name: buttonText }).click();
    
    // Wait for loader to appear and disappear
    await page.waitForSelector('.loadingSectionModal', { state: 'visible', timeout: 10000 }).catch(() => {});
    await page.waitForSelector('.loadingSectionModal', { state: 'hidden', timeout: 30000 }).catch(() => {});
    await page.waitForLoadState('networkidle');
    
    // Handle OKAY button if it appears
    await handleConfirmationDialog(page);
  }
  
  logger.info(`[NAVIGATION] Successfully navigated to ${serviceType} search results`);
}

/**
 * Navigate to hotel detail page from search results
 * @param page - Playwright page object
 * @param hotelIndex - Index of hotel to select (default: 0 for first hotel)
 */
export async function navigateToHotelDetailPage(
  page: Page,
  hotelIndex: number = 0
): Promise<void> {
  logger.info(`[NAVIGATION] Navigating to hotel detail page (index: ${hotelIndex})`);
  
  // Wait for hotel results to appear
  const hotelSelectors = [
    page.locator('div.cardLayout'),
    page.locator('[class*="hotel-card"]'),
    page.locator('[class*="property-card"]'),
  ];
  
  let hotelsFound = false;
  for (const selector of hotelSelectors) {
    try {
      await selector.first().waitFor({ state: "visible", timeout: 15000 });
      const count = await selector.count();
      if (count > 0) {
        hotelsFound = true;
        logger.info(`[NAVIGATION] Found ${count} hotel(s) using selector`);
        break;
      }
    } catch (error) {
      continue;
    }
  }
  
  if (!hotelsFound) {
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(2000);
    
    // Try one more time
    for (const selector of hotelSelectors) {
      const count = await selector.count();
      if (count > 0) {
        hotelsFound = true;
        break;
      }
    }
  }
  
  if (!hotelsFound) {
    throw new Error("No hotels found on the page. Search may not have completed yet.");
  }
  
  // Select hotel by index
  try {
    const maxHotelsToTry = Math.min(hotelIndex + 3, 10);
    
    for (let i = hotelIndex; i < maxHotelsToTry; i++) {
      const hotelCard = page.locator("div.cardLayout").nth(i);
      const isVisible = await hotelCard.isVisible().catch(() => false);
      
      if (!isVisible) {
        continue;
      }
      
      // Check if card is disabled
      const isDisabled = await hotelCard
        .getAttribute("aria-disabled")
        .catch(() => null) === "true"
        || await hotelCard
        .getAttribute("disabled")
        .catch(() => null) !== null;
      
      if (isDisabled) {
        logger.info(`[NAVIGATION] Hotel card ${i + 1} is disabled, skipping.`);
        continue;
      }
      
      try {
        await hotelCard.click({ timeout: 3000 });
        await page.waitForTimeout(2000);
        
        // Verify navigation
        const currentUrl = page.url();
        if (currentUrl.includes("details") || currentUrl.includes("hotel")) {
          logger.info(`[NAVIGATION] Successfully selected hotel card ${i + 1}`);
          await page.waitForLoadState('networkidle');
          return;
        }
      } catch (clickError) {
        logger.warn(`[NAVIGATION] Could not click hotel card ${i + 1}, trying next`);
        continue;
      }
    }
    
    throw new Error("Could not find any clickable hotel card");
  } catch (error) {
    logger.error(`[NAVIGATION] Error selecting hotel: ${error}`);
    throw error;
  }
}

/**
 * Navigate to hotel detail page review section
 * @param page - Playwright page object
 */
export async function navigateToHotelDetailReviewSection(page: Page): Promise<void> {
  logger.info('[NAVIGATION] Navigating to hotel review section');
  
  // First navigate to hotel detail page
  await navigateToHotelDetailPage(page);
  
  // Navigate to reviews section
  const reviewsTab = page.locator('text=/Rating & Reviews|Reviews/i');
  const reviewsTabCount = await reviewsTab.count();
  
  if (reviewsTabCount > 0) {
    await reviewsTab.first().waitFor({ state: 'visible' });
    await reviewsTab.first().click();
    await page.waitForLoadState('networkidle');
    logger.info('[NAVIGATION] Clicked reviews tab');
  } else {
    // Scroll to reviews section
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (globalThis as any).scrollTo(0, document.body.scrollHeight);
    });
    await page.waitForLoadState('networkidle');
    logger.info('[NAVIGATION] Scrolled to reviews section');
  }
}

/**
 * Navigate to booking/review page from hotel detail
 * @param page - Playwright page object
 */
export async function navigateToHotelReviewPage(page: Page): Promise<void> {
  logger.info('[NAVIGATION] Navigating to hotel review/booking page');
  
  // First navigate to hotel detail page
  await navigateToHotelDetailPage(page);
  
  // Handle any popups that might appear
  const { handleConfirmRoomPopup } = await import('./modal-handlers');
  await handleConfirmRoomPopup(page);
  
  // Try "Request to Book" button first, fallback to "Book Now"
  const requestToBookButton = page.getByRole("button", { name: /Request to Book/i });
  const requestToBookExists = await requestToBookButton.count();
  
  if (requestToBookExists > 0) {
    const isVisible = await requestToBookButton.isVisible().catch(() => false);
    if (isVisible) {
      await requestToBookButton.click();
      logger.info('[NAVIGATION] Clicked Request to Book button');
      // Handle popup again after clicking
      await handleConfirmRoomPopup(page);
    } else {
      await page.getByRole("button", { name: "Book Now" }).click();
      await handleConfirmRoomPopup(page);
    }
  } else {
    await page.getByRole("button", { name: "Book Now" }).click();
    await handleConfirmRoomPopup(page);
  }
  
  await page.waitForLoadState('networkidle');
  
  // Handle OKAY button if it appears
  await handleConfirmationDialog(page);
  
  logger.info('[NAVIGATION] Successfully navigated to review/booking page');
}

