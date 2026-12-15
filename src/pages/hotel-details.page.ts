/**
 * B2B MyBiz hotel details screen — assertion accessors only, no navigation.
 * Reached via reachHotelDetails() in src/utils/hotel-journey.ts.
 *
 * Covers both halves of the screen: the hotel information / room / property-rules blocks
 * (legacy tests/hotelDetailPage.spec.ts) and the Rating & Reviews section
 * (legacy tests/hotelDetailPageReviewSection.spec.ts).
 *
 * Every accessor is a count or a boolean rather than an assertion, so each ported test keeps
 * ownership of its own expect() and of how tolerant it wants to be. UAT hotel inventory
 * rotates daily, so nothing here may assume a specific hotel, room, review or date.
 */

import { Page } from '@playwright/test';
import { createB2BHotelFunnelLocators, B2BHotelFunnelLocators } from '../config/funnel-locators';
import { FUNNEL_HOTEL_CONTENT_SUITE } from '../config/funnel-test-data';
import logger from '../utils/logger';
import { T, PAUSE } from '../config/timeouts';

const CONTENT = FUNNEL_HOTEL_CONTENT_SUITE;

/** tsconfig lib is ES2020 with no `dom`, so browser globals only type-check as string expressions */
const scrollToFractionExpression = (ratio: number): string =>
  `window.scrollTo(0, document.body.scrollHeight * ${ratio})`;
const SCROLL_TO_TOP = 'window.scrollTo(0, 0)';

export class HotelDetailsPage {
  private readonly loc: B2BHotelFunnelLocators;

  constructor(private readonly page: Page) {
    this.loc = createB2BHotelFunnelLocators(page);
  }

  currentUrl(): string {
    return this.page.url();
  }

  // -- Hotel information -------------------------------------------------

  async isHotelNameVisible(timeoutMs = CONTENT.timeouts.contentVisibleMs): Promise<boolean> {
    return this.loc.detailsHotelName.isVisible({ timeout: timeoutMs }).catch(() => false);
  }

  async countHotelImages(): Promise<number> {
    return this.loc.detailsHotelImages.count();
  }

  /** Marketing copy is optional on some properties — the legacy test only logged its absence */
  async isDescriptionVisible(timeoutMs = CONTENT.timeouts.optionalContentMs): Promise<boolean> {
    return this.loc.detailsHotelDescription.isVisible({ timeout: timeoutMs }).catch(() => false);
  }

  async isCheckInOutVisible(timeoutMs = CONTENT.timeouts.optionalContentMs): Promise<boolean> {
    return this.loc.detailsCheckInOutLabels
      .first()
      .isVisible({ timeout: timeoutMs })
      .catch(() => false);
  }

  // -- Room options ------------------------------------------------------

  async countRoomTypes(): Promise<number> {
    return this.loc.detailsRoomTypes.count();
  }

  async countRoomPrices(): Promise<number> {
    return this.loc.detailsRoomPrices.count();
  }

  /** Select or Book Now — either proves a bookable room rendered */
  async countRoomCtaButtons(): Promise<number> {
    return this.loc.detailsRoomCtaButtons.count();
  }

  async countSelectRoomButtons(): Promise<number> {
    return this.loc.detailsSelectRoomButtons.count();
  }

  async countBookNowButtons(): Promise<number> {
    return this.loc.detailsBookNowButtons.count();
  }

  /** @returns false when no Select button exists (some properties only expose Book Now) */
  async clickFirstSelectRoom(): Promise<boolean> {
    const button = this.loc.detailsSelectRoomButtons.first();
    if ((await this.countSelectRoomButtons()) === 0) {
      logger.info('[HOTEL DETAILS] No Select button on this property');
      return false;
    }
    await button.waitFor({ state: 'visible', timeout: CONTENT.timeouts.optionalContentMs });
    await button.scrollIntoViewIfNeeded().catch(() => null);
    await button.click();
    logger.info('[HOTEL DETAILS] Clicked Select on the first room');
    return true;
  }

  async isBookNowVisible(timeoutMs = CONTENT.timeouts.optionalContentMs): Promise<boolean> {
    return this.loc.detailsBookNowButtons
      .first()
      .isVisible({ timeout: timeoutMs })
      .catch(() => false);
  }

  // -- Property rules ----------------------------------------------------

  async isPropertyRulesVisible(timeoutMs = CONTENT.timeouts.contentVisibleMs): Promise<boolean> {
    return this.loc.detailsPropertyRulesHeading.isVisible({ timeout: timeoutMs }).catch(() => false);
  }

  async countPropertyRuleCheckInOutLabels(): Promise<number> {
    return this.loc.detailsPropertyRulesCheckInOut.count();
  }

  /** Guest-profile rules are org/property dependent and may legitimately be absent */
  async countGuestProfileRules(): Promise<number> {
    return this.loc.detailsGuestProfileRules.count();
  }

  // -- Section navigation ------------------------------------------------

  async countSectionTabs(): Promise<number> {
    return this.loc.detailsSectionTabs.count();
  }

  async clickSectionTab(index: number): Promise<void> {
    const tab = this.loc.detailsSectionTabs.nth(index);
    await tab.waitFor({ state: 'visible', timeout: CONTENT.timeouts.optionalContentMs });
    await tab.click();
    await this.page.waitForTimeout(PAUSE.short);
  }

  /** Clicks up to maxTabsToClick tabs; @returns how many were actually clicked */
  async clickAvailableSectionTabs(
    maxTabs = CONTENT.sections.maxTabsToClick
  ): Promise<number> {
    const tabCount = await this.countSectionTabs();
    const clickable = Math.min(tabCount, maxTabs);
    for (let i = 0; i < clickable; i++) {
      await this.clickSectionTab(i);
    }
    logger.info(`[HOTEL DETAILS] Clicked ${clickable} of ${tabCount} section tab(s)`);
    return clickable;
  }

  async isMainContentVisible(): Promise<boolean> {
    return this.loc.detailsMainContent.isVisible({ timeout: T.probe }).catch(() => false);
  }

  async scrollToFraction(fraction: number): Promise<void> {
    await this.page.evaluate(scrollToFractionExpression(fraction));
    // Details page keeps polling reviews/photos — networkidle never settles on prod.
    await this.page.waitForTimeout(PAUSE.medium);
  }

  async scrollToBottom(): Promise<void> {
    await this.scrollToFraction(1);
  }

  async scrollToTop(): Promise<void> {
    await this.page.evaluate(SCROLL_TO_TOP);
    await this.page.waitForTimeout(PAUSE.short);
  }

  /** Quarter → half → bottom, the legacy fallback when no section tabs are rendered */
  async scrollThroughSections(): Promise<void> {
    for (const fraction of [0.25, 0.5, 1]) {
      await this.scrollToFraction(fraction);
    }
  }

  // -- Reviews section ---------------------------------------------------

  /**
   * Click the Rating & Reviews tab, falling back to scrolling to the bottom.
   * @returns true when the tab was clicked, false when it fell back to scrolling
   */
  async openReviewsSection(): Promise<boolean> {
    if (await this.loc.detailsReviewsTab.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await this.loc.detailsReviewsTab.click();
      await this.page.waitForTimeout(PAUSE.short);
      logger.info('[HOTEL DETAILS] Opened reviews via the Rating & Reviews tab');
      return true;
    }
    await this.scrollToBottom();
    logger.info('[HOTEL DETAILS] No reviews tab — scrolled to the reviews section');
    return false;
  }

  async isReviewsSectionVisible(timeoutMs = CONTENT.timeouts.contentVisibleMs): Promise<boolean> {
    return this.loc.reviewsSectionHeading.isVisible({ timeout: timeoutMs }).catch(() => false);
  }

  async isOverallRatingWordVisible(
    timeoutMs = CONTENT.timeouts.contentVisibleMs
  ): Promise<boolean> {
    return this.loc.reviewsOverallRatingWord.isVisible({ timeout: timeoutMs }).catch(() => false);
  }

  async countRatingScores(): Promise<number> {
    return this.loc.reviewsRatingScores.count();
  }

  async countRatingCountLabels(): Promise<number> {
    return this.loc.reviewsRatingCountLabels.count();
  }

  async countRatingCategories(): Promise<number> {
    return this.loc.reviewsRatingCategories.count();
  }

  /** Percentage breakdown is not rendered for properties with few reviews */
  async countRatingPercentages(): Promise<number> {
    return this.loc.reviewsRatingPercentages.count();
  }

  async isUserReviewsHeadingVisible(
    timeoutMs = CONTENT.timeouts.contentVisibleMs
  ): Promise<boolean> {
    return this.loc.reviewsUserReviewsHeading.isVisible({ timeout: timeoutMs }).catch(() => false);
  }

  async countReviewBodyTexts(): Promise<number> {
    return this.loc.reviewsBodyTexts.count();
  }

  async countReviewContentKeywords(): Promise<number> {
    return this.loc.reviewsContentKeywords.count();
  }

  async countReviewTitles(): Promise<number> {
    return this.loc.reviewsTitles.count();
  }

  async countAnyReviewNodes(): Promise<number> {
    return this.loc.reviewsAnyReviewNodes.count();
  }

  /** Date-agnostic: matches "12 Nov 2025", "Nov'25", "12/11/2025" and bare years */
  async countReviewerDates(): Promise<number> {
    return this.loc.reviewsReviewerDates.count();
  }

  async countReadAllReviewsLinks(): Promise<number> {
    return this.loc.reviewsReadAllLinks.count();
  }

  /** @returns false when all reviews are already inline and no link exists */
  async clickReadAllReviews(): Promise<boolean> {
    if ((await this.countReadAllReviewsLinks()) === 0) {
      logger.info('[HOTEL DETAILS] No Read all Reviews link — all reviews already inline');
      return false;
    }
    await this.loc.reviewsReadAllLink.waitFor({
      state: 'visible',
      timeout: CONTENT.timeouts.optionalContentMs,
    });
    await this.loc.reviewsReadAllLink.click();
    await this.page.waitForTimeout(PAUSE.short);
    logger.info('[HOTEL DETAILS] Clicked Read all Reviews');
    return true;
  }
}
