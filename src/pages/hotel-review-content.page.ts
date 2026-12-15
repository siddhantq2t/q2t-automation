/**
 * B2B MyBiz hotel review/booking page — rating content plus ADD TO ITINERARY.
 * Reached via reachHotelReview() in src/utils/hotel-journey.ts.
 *
 * Ports the rating assertions of legacy tests/hotelReviewPage.spec.ts and the
 * remarks → ADD TO ITINERARY → Proceed for review flow of tests/addToIternary.spec.ts.
 *
 * The rating widgets on this page have no testids and no stable roles, so each check is a
 * multi-strategy probe (numeric score, rating word, star markup) exactly as the legacy test
 * did: a property with no reviews must not fail the spec.
 */

import { Page } from '@playwright/test';
import { createB2BHotelFunnelLocators, B2BHotelFunnelLocators } from '../config/funnel-locators';
import { FUNNEL_HOTEL_CONTENT_SUITE } from '../config/funnel-test-data';
import logger from '../utils/logger';
import { T } from '../config/timeouts';

const CONTENT = FUNNEL_HOTEL_CONTENT_SUITE;

/** Counts behind hasRatingDistribution(), surfaced so a spec can log what it actually found */
export type RatingDistributionSummary = {
  ratingContainers: number;
  percentages: number;
  progressBars: number;
  categoryLabels: number;
  hasAny: boolean;
};

export class HotelReviewContentPage {
  private readonly loc: B2BHotelFunnelLocators;

  constructor(private readonly page: Page) {
    this.loc = createB2BHotelFunnelLocators(page);
  }

  currentUrl(): string {
    return this.page.url();
  }

  async waitForNetworkIdle(): Promise<void> {
    await this.page.waitForLoadState('networkidle');
  }

  // -- Overall rating ----------------------------------------------------

  /** A score rendered alone in its own node, e.g. "3.9" or "4" */
  async hasNumericRating(): Promise<boolean> {
    return (await this.loc.reviewPageExactRatingScore.count()) > 0;
  }

  async hasRatingWord(): Promise<boolean> {
    return (await this.loc.reviewPageRatingWords.count()) > 0;
  }

  async hasStarElements(): Promise<boolean> {
    return (await this.loc.reviewPageStarElements.count()) > 0;
  }

  /** Any one of score / word / stars is enough to prove a rating rendered */
  async hasAnyRatingIndicator(): Promise<boolean> {
    return (
      (await this.hasNumericRating()) ||
      (await this.hasRatingWord()) ||
      (await this.hasStarElements())
    );
  }

  async countReviewOrRatingText(): Promise<number> {
    return this.loc.reviewPageReviewOrRatingText.count();
  }

  async hasReviewCountText(): Promise<boolean> {
    return (await this.countReviewOrRatingText()) > 0;
  }

  // -- Rating distribution ----------------------------------------------

  async countRatingContainers(): Promise<number> {
    return this.loc.reviewPageRatingContainers.count();
  }

  async countPercentages(): Promise<number> {
    return this.loc.reviewPagePercentages.count();
  }

  async countProgressBars(): Promise<number> {
    return this.loc.reviewPageProgressBars.count();
  }

  async countCategoryLabels(): Promise<number> {
    return this.loc.reviewPageCategoryLabels.count();
  }

  async getRatingDistributionSummary(): Promise<RatingDistributionSummary> {
    const ratingContainers = await this.countRatingContainers();
    const percentages = await this.countPercentages();
    const progressBars = await this.countProgressBars();
    const categoryLabels = await this.countCategoryLabels();
    const hasAny =
      ratingContainers > 0 || percentages > 0 || progressBars > 0 || categoryLabels > 0;

    logger.info(
      `[HOTEL REVIEW CONTENT] Distribution: ${ratingContainers} container(s), ${percentages} percentage(s), ` +
        `${progressBars} bar(s), ${categoryLabels} category label(s)`
    );
    return { ratingContainers, percentages, progressBars, categoryLabels, hasAny };
  }

  async hasRatingDistribution(): Promise<boolean> {
    return (await this.getRatingDistributionSummary()).hasAny;
  }

  // -- Remarks → ADD TO ITINERARY → Proceed for review -------------------

  /**
   * Fill the remarks box. Its <label> is empty, so getByLabel('') is the only handle;
   * falls back to the first visible textbox if that stops resolving.
   */
  async fillRemarks(value: string = CONTENT.addToItinerary.remarks): Promise<boolean> {
    const labelled = this.loc.reviewPageRemarksInput;
    if (await labelled.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await labelled.click();
      await labelled.fill(value);
      logger.info('[HOTEL REVIEW CONTENT] Filled remarks via the empty-label input');
      return true;
    }

    const fallback = this.loc.reviewPageTextboxes.first();
    if (await fallback.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await fallback.fill(value);
      logger.info('[HOTEL REVIEW CONTENT] Filled remarks via the first textbox fallback');
      return true;
    }

    logger.warn('[HOTEL REVIEW CONTENT] No remarks input found on the review page');
    return false;
  }

  async isAddToItineraryVisible(timeoutMs = CONTENT.timeouts.contentVisibleMs): Promise<boolean> {
    return this.loc.addToItinerary.isVisible({ timeout: timeoutMs }).catch(() => false);
  }

  async clickAddToItinerary(timeoutMs = CONTENT.timeouts.contentVisibleMs): Promise<void> {
    const cta = this.loc.addToItinerary;
    await cta.waitFor({ state: 'visible', timeout: timeoutMs });
    await cta.scrollIntoViewIfNeeded().catch(() => null);
    await cta.click();
    logger.info('[HOTEL REVIEW CONTENT] Clicked ADD TO ITINERARY');
  }

  /** ADD TO ITINERARY returns to Q2T /createRequest, where Proceed for review appears */
  async waitForProceedForReview(
    timeoutMs = CONTENT.addToItinerary.proceedTimeoutMs
  ): Promise<void> {
    await this.loc.reviewPageProceedForReview.waitFor({ state: 'visible', timeout: timeoutMs });
    await this.page.waitForLoadState('networkidle');
  }

  async clickProceedForReview(): Promise<void> {
    await this.loc.reviewPageProceedForReview.click();
    logger.info('[HOTEL REVIEW CONTENT] Clicked Proceed for review');
  }
}
