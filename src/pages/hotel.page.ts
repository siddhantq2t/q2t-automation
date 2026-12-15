/**
 * Hotel Page Object
 * Handles hotel search, detail page, reviews, and booking interactions
 */

import { Page, Locator } from '@playwright/test';
import { BasePage } from './base.page';
import { handleConfirmRoomPopup, handleConfirmationDialog } from '../utils/modal-handlers';
import { navigateToServiceSearch, navigateToHotelDetailPage } from '../utils/navigation-helpers';
import logger from '../utils/logger';

export class HotelPage extends BasePage {
  // Search Page Elements
  private readonly accommodationTab: Locator;
  private readonly cityInput: Locator;
  private readonly checkInDateButton: Locator;
  private readonly searchAccommodationButton: Locator;
  private readonly filtersSection: Locator;
  private readonly hotelResults: Locator;
  
  // Filter Elements
  private readonly gstAssuredFilter: Locator;
  private readonly breakfastIncludedFilter: Locator;
  private readonly veryGoodRatingFilter: Locator;
  
  // Detail Page Elements
  private readonly hotelName: Locator;
  private readonly hotelImages: Locator;
  private readonly hotelDescription: Locator;
  private readonly checkInOutTimes: Locator;
  private readonly roomTypes: Locator;
  private readonly roomPrices: Locator;
  private readonly selectButtons: Locator;
  private readonly bookNowButton: Locator;
  private readonly requestToBookButton: Locator;
  private readonly propertyRulesSection: Locator;
  private readonly reviewsTab: Locator;
  private readonly detailPageTabs: Locator;
  
  // Reviews Section Elements
  private readonly reviewDistribution: Locator;
  private readonly individualReviews: Locator;
  private readonly readAllReviewsButton: Locator;
  
  // Booking Page Elements
  private readonly addToItineraryButton: Locator;
  private readonly proceedForReviewButton: Locator;
  private readonly completeBookingButton: Locator;

  constructor(page: Page) {
    super(page);

    // Search Page
    this.accommodationTab = page.locator('#accommodation-tab');
    this.cityInput = page.getByRole("textbox", { name: "Enter City" });
    this.checkInDateButton = page.getByText("+ADD CHECK-IN DATE");
    this.searchAccommodationButton = page.getByRole("button", {
      name: /(Search|Add)\s+Accommodation/i,
    });
    this.filtersSection = page.locator('text=Select Filters');
    this.hotelResults = page.locator("div.cardLayout");
    
    // Filters
    this.gstAssuredFilter = page.locator('span').filter({ hasText: 'GST Assured' });
    this.breakfastIncludedFilter = page.locator('span').filter({ hasText: 'Breakfast Included' });
    this.veryGoodRatingFilter = page.locator('span').filter({ hasText: 'Very Good: 3.5+' });
    
    // Detail Page
    this.hotelName = page.locator('text=/Hotel.*/').first();
    this.hotelImages = page.locator('img[alt*="property-image"], img[alt*="hotel image"]');
    this.hotelDescription = page.locator('text=/Set in|features|offers/').first();
    this.checkInOutTimes = page.locator('text=/Check-in|Check-out/');
    this.roomTypes = page.locator('text=/Deluxe|Super Deluxe|Family|Quad/');
    this.roomPrices = page.locator('text=/₹|per night|Per room/');
    this.selectButtons = page.getByRole("button", { name: /Select/i });
    this.bookNowButton = page.getByRole("button", { name: "Book Now" });
    this.requestToBookButton = page.getByRole("button", { name: /Request to Book/i });
    this.propertyRulesSection = page.locator('text=/Property Rules/i');
    this.reviewsTab = page.locator('text=/Rating & Reviews|Reviews/i');
    this.detailPageTabs = page.locator('span.lg\\:mr-14');
    
    // Reviews
    this.reviewDistribution = page.locator('[class*="review-distribution"], [class*="rating-distribution"]');
    this.individualReviews = page.locator('[class*="review-item"], [class*="review-card"]');
    this.readAllReviewsButton = page.getByRole("button", { name: /Read All Reviews|View All Reviews/i });
    
    // Booking
    this.addToItineraryButton = page.getByRole("button", { name: "ADD TO ITINERARY" });
    this.proceedForReviewButton = page.getByRole("button", { name: "Proceed for review" });
    this.completeBookingButton = page.getByRole("button", { name: "Complete Booking" });
  }

  /**
   * Navigate to hotel search page
   */
  async navigateToHotelSearch(city: string = 'Delhi', daysFromToday: number = 2, daysAfterStart: number = 3): Promise<void> {
    logger.info(`[HOTEL PAGE] Navigating to hotel search for ${city}`);
    await navigateToServiceSearch(this.page, 'hotel', city, daysFromToday, daysAfterStart);
  }

  /**
   * Apply hotel filter
   */
  async applyFilter(filterName: string): Promise<boolean> {
    logger.info(`[HOTEL PAGE] Applying filter: ${filterName}`);
    
    const filterSelectors: Record<string, Locator> = {
      'GST Assured': this.gstAssuredFilter,
      'Breakfast Included': this.breakfastIncludedFilter,
      'Very Good: 3.5+': this.veryGoodRatingFilter,
    };
    
    const filter = filterSelectors[filterName];
    if (!filter) {
      logger.warn(`[HOTEL PAGE] Filter not found: ${filterName}`);
      return false;
    }
    
    try {
      const isVisible = await filter.isVisible({ timeout: 3000 }).catch(() => false);
      if (isVisible) {
        await filter.waitFor({ state: 'visible' });
        await filter.click();
        logger.info(`[HOTEL PAGE] Applied filter: ${filterName}`);
        return true;
      } else {
        logger.info(`[HOTEL PAGE] Filter not visible: ${filterName}`);
        return false;
      }
    } catch (error) {
      logger.warn(`[HOTEL PAGE] Error applying filter ${filterName}: ${error}`);
      return false;
    }
  }

  /**
   * Apply multiple filters
   */
  async applyFilters(filterNames: string[]): Promise<void> {
    for (const filterName of filterNames) {
      await this.applyFilter(filterName);
      await this.page.waitForTimeout(500);
    }
    await this.page.waitForLoadState('networkidle');
  }

  /**
   * Get hotel results count
   */
  async getHotelResultsCount(): Promise<number> {
    const count = await this.hotelResults.count();
    logger.info(`[HOTEL PAGE] Found ${count} hotel results`);
    return count;
  }

  /**
   * Scroll to load more hotels
   */
  async scrollToLoadMoreHotels(maxScrollAttempts: number = 5): Promise<number> {
    logger.info('[HOTEL PAGE] Scrolling to load more hotels');
    
    let previousCount = await this.getHotelResultsCount();
    let scrollAttempts = 0;
    
    while (scrollAttempts < maxScrollAttempts) {
      // Scroll to bottom
      await this.page.evaluate(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (globalThis as any).scrollTo(0, document.body.scrollHeight);
      });
      
      await this.page.waitForLoadState('networkidle');
      await this.page.waitForTimeout(1000);
      
      const currentCount = await this.getHotelResultsCount();
      logger.info(`[HOTEL PAGE] After scroll ${scrollAttempts + 1}, hotel count: ${currentCount}`);
      
      if (currentCount === previousCount) {
        logger.info('[HOTEL PAGE] No new hotels loaded, stopping scroll');
        break;
      }
      
      previousCount = currentCount;
      scrollAttempts++;
    }
    
    return previousCount;
  }

  /**
   * Select first hotel from search results
   */
  async selectFirstHotel(): Promise<void> {
    logger.info('[HOTEL PAGE] Selecting first hotel');
    await navigateToHotelDetailPage(this.page, 0);
  }

  /**
   * Verify hotel information on detail page
   */
  async verifyHotelInformation(): Promise<boolean> {
    logger.info('[HOTEL PAGE] Verifying hotel information');
    
    const url = this.page.url();
    if (!url.includes('details') && !url.includes('hotel')) {
      logger.error('[HOTEL PAGE] Not on hotel detail page');
      return false;
    }
    
    // Verify hotel name
    const nameVisible = await this.hotelName.isVisible({ timeout: 10000 }).catch(() => false);
    if (!nameVisible) {
      logger.error('[HOTEL PAGE] Hotel name not visible');
      return false;
    }
    
    // Verify images
    const imageCount = await this.hotelImages.count();
    if (imageCount === 0) {
      logger.warn('[HOTEL PAGE] No hotel images found');
    }
    
    // Verify check-in/out times
    const checkInOutVisible = await this.checkInOutTimes.first().isVisible({ timeout: 5000 }).catch(() => false);
    if (!checkInOutVisible) {
      logger.warn('[HOTEL PAGE] Check-in/out times not visible');
    }
    
    logger.info('[HOTEL PAGE] Hotel information verified');
    return true;
  }

  /**
   * Verify room options
   */
  async verifyRoomOptions(): Promise<boolean> {
    logger.info('[HOTEL PAGE] Verifying room options');
    
    await this.page.waitForTimeout(2000);
    
    const roomCount = await this.roomTypes.count();
    if (roomCount === 0) {
      logger.error('[HOTEL PAGE] No room types found');
      return false;
    }
    
    const priceCount = await this.roomPrices.count();
    if (priceCount === 0) {
      logger.warn('[HOTEL PAGE] No room prices found');
    }
    
    const selectButtonCount = await this.selectButtons.count();
    if (selectButtonCount === 0) {
      logger.warn('[HOTEL PAGE] No Select/Book Now buttons found');
    }
    
    logger.info(`[HOTEL PAGE] Found ${roomCount} room types, ${priceCount} prices, ${selectButtonCount} buttons`);
    return true;
  }

  /**
   * Verify property rules
   */
  async verifyPropertyRules(): Promise<boolean> {
    logger.info('[HOTEL PAGE] Verifying property rules');
    
    // Scroll to property rules section
    await this.page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (globalThis as any).scrollTo(0, document.body.scrollHeight * 0.7);
    });
    await this.page.waitForLoadState('networkidle');
    
    const rulesVisible = await this.propertyRulesSection.first().isVisible({ timeout: 10000 }).catch(() => false);
    if (!rulesVisible) {
      logger.error('[HOTEL PAGE] Property rules section not visible');
      return false;
    }
    
    const checkInOutRules = await this.checkInOutTimes.count();
    if (checkInOutRules === 0) {
      logger.warn('[HOTEL PAGE] No check-in/out rules found');
    }
    
    logger.info('[HOTEL PAGE] Property rules verified');
    return true;
  }

  /**
   * Select a room option
   */
  async selectRoomOption(): Promise<boolean> {
    logger.info('[HOTEL PAGE] Selecting room option');
    
    await this.page.waitForLoadState('networkidle');
    
    const selectButtonCount = await this.selectButtons.count();
    if (selectButtonCount === 0) {
      logger.warn('[HOTEL PAGE] No Select buttons found');
      return false;
    }
    
    try {
      await this.selectButtons.first().waitFor({ state: 'visible' });
      await this.selectButtons.first().click();
      await this.page.waitForLoadState('networkidle');
      
      // Verify that selection was made (check for Book Now button)
      const bookNowVisible = await this.bookNowButton.first().isVisible({ timeout: 5000 }).catch(() => false);
      if (bookNowVisible) {
        logger.info('[HOTEL PAGE] Room selected successfully');
        return true;
      }
    } catch (error) {
      logger.warn(`[HOTEL PAGE] Error selecting room: ${error}`);
    }
    
    return false;
  }

  /**
   * Navigate between sections/tabs on detail page
   */
  async navigateBetweenSections(): Promise<void> {
    logger.info('[HOTEL PAGE] Navigating between sections');
    
    const tabCount = await this.detailPageTabs.count();
    logger.info(`[HOTEL PAGE] Found ${tabCount} tabs`);
    
    if (tabCount > 0) {
      // Click on each tab (up to 4 tabs)
      for (let i = 0; i < Math.min(tabCount, 4); i++) {
        const tab = this.detailPageTabs.nth(i);
        await tab.waitFor({ state: 'visible' });
        await tab.click();
        await this.page.waitForLoadState('networkidle');
        logger.info(`[HOTEL PAGE] Clicked tab ${i + 1}`);
      }
    } else {
      // If no tabs, scroll through sections
      await this.page.evaluate(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (globalThis as any).scrollTo(0, document.body.scrollHeight / 4);
      });
      await this.page.waitForLoadState('networkidle');
      
      await this.page.evaluate(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (globalThis as any).scrollTo(0, document.body.scrollHeight / 2);
      });
      await this.page.waitForLoadState('networkidle');
      
      await this.page.evaluate(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (globalThis as any).scrollTo(0, document.body.scrollHeight);
      });
      await this.page.waitForLoadState('networkidle');
    }
  }

  /**
   * Navigate to reviews section
   */
  async navigateToReviewsSection(): Promise<void> {
    logger.info('[HOTEL PAGE] Navigating to reviews section');
    
    const reviewsTabCount = await this.reviewsTab.count();
    
    if (reviewsTabCount > 0) {
      await this.reviewsTab.first().waitFor({ state: 'visible' });
      await this.reviewsTab.first().click();
      await this.page.waitForLoadState('networkidle');
      logger.info('[HOTEL PAGE] Clicked reviews tab');
    } else {
      // Scroll to reviews section
      await this.page.evaluate(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (globalThis as any).scrollTo(0, document.body.scrollHeight);
      });
      await this.page.waitForLoadState('networkidle');
      logger.info('[HOTEL PAGE] Scrolled to reviews section');
    }
  }

  /**
   * Verify reviews section
   */
  async verifyReviewsSection(): Promise<boolean> {
    logger.info('[HOTEL PAGE] Verifying reviews section');
    
    const reviewsTabVisible = await this.reviewsTab.first().isVisible({ timeout: 5000 }).catch(() => false);
    if (!reviewsTabVisible) {
      logger.warn('[HOTEL PAGE] Reviews tab not visible');
      return false;
    }
    
    return true;
  }

  /**
   * Verify review distribution
   */
  async verifyReviewDistribution(): Promise<boolean> {
    logger.info('[HOTEL PAGE] Verifying review distribution');
    
    const distributionVisible = await this.reviewDistribution.first().isVisible({ timeout: 5000 }).catch(() => false);
    if (!distributionVisible) {
      logger.warn('[HOTEL PAGE] Review distribution not visible');
      return false;
    }
    
    return true;
  }

  /**
   * Verify individual reviews
   */
  async verifyIndividualReviews(): Promise<boolean> {
    logger.info('[HOTEL PAGE] Verifying individual reviews');
    
    const reviewCount = await this.individualReviews.count();
    if (reviewCount === 0) {
      logger.warn('[HOTEL PAGE] No individual reviews found');
      return false;
    }
    
    logger.info(`[HOTEL PAGE] Found ${reviewCount} individual reviews`);
    return true;
  }

  /**
   * Click "Read All Reviews" button
   */
  async readAllReviews(): Promise<boolean> {
    logger.info('[HOTEL PAGE] Clicking Read All Reviews');
    
    const buttonVisible = await this.readAllReviewsButton.isVisible({ timeout: 5000 }).catch(() => false);
    if (!buttonVisible) {
      logger.warn('[HOTEL PAGE] Read All Reviews button not visible');
      return false;
    }
    
    await this.readAllReviewsButton.click();
    await this.page.waitForLoadState('networkidle');
    logger.info('[HOTEL PAGE] Clicked Read All Reviews');
    return true;
  }

  /**
   * Click Book Now or Request to Book
   */
  async clickBookNow(): Promise<void> {
    logger.info('[HOTEL PAGE] Clicking Book Now');
    
    // Handle popup first
    await handleConfirmRoomPopup(this.page);
    
    // Try Request to Book first, fallback to Book Now
    const requestToBookExists = await this.requestToBookButton.count();
    
    if (requestToBookExists > 0) {
      const isVisible = await this.requestToBookButton.isVisible().catch(() => false);
      if (isVisible) {
        await this.requestToBookButton.click();
        logger.info('[HOTEL PAGE] Clicked Request to Book button');
        await handleConfirmRoomPopup(this.page);
      } else {
        await this.bookNowButton.click();
        await handleConfirmRoomPopup(this.page);
      }
    } else {
      await this.bookNowButton.click();
      await handleConfirmRoomPopup(this.page);
    }
    
    await this.page.waitForLoadState('networkidle');
    
    // Handle OKAY button if it appears
    await handleConfirmationDialog(this.page);
  }

  /**
   * Add hotel to itinerary
   */
  async addToItinerary(notes: string = 'test'): Promise<void> {
    logger.info('[HOTEL PAGE] Adding hotel to itinerary');
    
    // Fill notes if there's an input
    const notesInput = this.page.getByLabel("", { exact: true });
    const notesInputCount = await notesInput.count();
    if (notesInputCount > 0) {
      await notesInput.first().click();
      await notesInput.first().fill(notes);
    }
    
    // Click ADD TO ITINERARY
    await this.addToItineraryButton.waitFor({ state: 'visible' });
    await this.addToItineraryButton.click();
    
    // Wait for Proceed for review button
    await this.proceedForReviewButton.waitFor({ state: 'visible', timeout: 15000 });
    await this.page.waitForLoadState('networkidle');
    
    logger.info('[HOTEL PAGE] Hotel added to itinerary');
  }

  /**
   * Proceed for review
   */
  async proceedForReview(): Promise<void> {
    logger.info('[HOTEL PAGE] Proceeding for review');
    await this.proceedForReviewButton.click();
    await this.page.waitForLoadState('networkidle');
  }
}

