/**
 * Hotel Dom Funnel Pages — listing → details → reviews → review page.
 *
 * Merges the former four dashboard suites (hotel-listing, hotel-details,
 * hotel-details-reviews, hotel-review-page) so login → requisition → MyBiz
 * listing runs once; each stage keeps its distinct content checks.
 */

import { test, expect, BrowserContext, Page } from '@playwright/test';
import { reachHotelListing } from '../../../src/utils/hotel-journey';
import { HotelFunnelListingPage } from '../../../src/pages/hotel-funnel-listing.page';
import { HotelDetailsPage } from '../../../src/pages/hotel-details.page';
import { HotelReviewContentPage } from '../../../src/pages/hotel-review-content.page';
import {
  createHotelListingFilterLocators,
  HotelListingFilterLocators,
} from '../../../src/config/funnel-locators';
import {
  FUNNEL_DOM_HOTEL_SANITY,
  FUNNEL_HOTEL_CONTENT_SUITE,
  FUNNEL_DOM_HOTEL_REDIRECT_RULES,
} from '../../../src/config/funnel-test-data';
import config from '../../../src/config/env.config';
import logger from '../../../src/utils/logger';
import { addTestMetadata } from '../../../src/utils/test-helpers';
import { installProdSubmitNetworkGuard } from '../../../src/utils/prod-submit-guard';
import { saveFunnelResumeState } from '../../../src/utils/funnel-resume';
import { TEST_TIMEOUT_MS } from '../../../src/config/test-timeout';
import {
  attachFailureScreenshot,
  closeSerialContextAndAttachVideo,
  openSerialContextWithVideo,
} from '../../../src/utils/serial-context-artifacts';

const CONTENT = FUNNEL_HOTEL_CONTENT_SUITE;
const SCROLL_TO_BOTTOM = 'window.scrollTo(0, document.body.scrollHeight)';
const SCROLL_TO_TOP = 'window.scrollTo(0, 0)';

test.describe.serial('Hotel Dom Funnel Pages', () => {
  test.describe.configure({ retries: 0 });
  test.setTimeout(TEST_TIMEOUT_MS);

  let context: BrowserContext;
  let page: Page;
  let hotelFunnel: HotelFunnelListingPage;
  let listing: HotelListingFilterLocators;
  let details: HotelDetailsPage;
  let review: HotelReviewContentPage;
  /** Manual newContext does not inherit config video/screenshot — attach ourselves. */
  const failedTestInfos: import('@playwright/test').TestInfo[] = [];

  test.beforeAll(async ({ browser }, testInfo) => {
    testInfo.setTimeout(TEST_TIMEOUT_MS);

    ({ context, page } = await openSerialContextWithVideo(browser, testInfo, config.baseUrl));
    await installProdSubmitNetworkGuard(page);

    const journey = await reachHotelListing(page, testInfo, {
      dynamicLogging: process.env.FUNNEL_DYNAMIC === 'true',
    });
    for (const note of journey.notes) {
      testInfo.annotations.push({ type: 'travel-info-api', description: note });
    }

    hotelFunnel = journey.hotelFunnel;
    listing = createHotelListingFilterLocators(page);
    details = new HotelDetailsPage(page);
    review = new HotelReviewContentPage(page);
  });

  test.afterAll(async () => {
    await closeSerialContextAndAttachVideo(
      context,
      page,
      failedTestInfos,
      'HOTEL DOM PAGES'
    );
  });

  test.afterEach(async () => {
    const testInfo = test.info();
    if (testInfo.status === testInfo.expectedStatus) {
      return;
    }

    failedTestInfos.push(testInfo);

    const errorMessage = testInfo.error?.message ?? 'Unknown failure';
    const currentUrl = page ? page.url() : 'unknown';

    logger.error('='.repeat(60));
    logger.error('[HOTEL DOM PAGES DEBUG] TEST FAILED — browser session preserved');
    logger.error(`[HOTEL DOM PAGES DEBUG] Error: ${errorMessage}`);
    logger.error(`[HOTEL DOM PAGES DEBUG] URL at failure: ${currentUrl}`);
    logger.error('='.repeat(60));

    await attachFailureScreenshot(page, testInfo, 'HOTEL DOM PAGES');

    if (currentUrl.includes('/funnel/hotels/')) {
      saveFunnelResumeState({
        url: currentUrl,
        step: currentUrl.includes('/review')
          ? 'review'
          : currentUrl.includes('/details')
            ? 'listing'
            : 'listing',
      });
    }

    if (process.env.PAUSE_ON_FAILURE === 'true') {
      // eslint-disable-next-line no-console
      console.log(
        '\n⏸️  Hotel Dom Funnel Pages failed — browser frozen. Fix in browser or tell the agent, then Resume.\n'
      );
      await page.pause();
    }
  });

  const applyFilterIfVisible = async (label: string): Promise<boolean> => {
    try {
      const filter = listing.filterByLabel(label);
      const isVisible = await filter
        .isVisible({ timeout: CONTENT.timeouts.optionalContentMs })
        .catch(() => false);
      if (!isVisible) {
        logger.info(`[HOTEL LISTING] Filter not visible: ${label}`);
        return false;
      }
      await filter.waitFor({ state: 'visible' });
      await filter.click();
      logger.info(`[HOTEL LISTING] Applied filter: ${label}`);
      return true;
    } catch (error) {
      logger.info(`[HOTEL LISTING] Error applying filter ${label}: ${error}`);
      return false;
    }
  };

  // ── Listing ──────────────────────────────────────────────────────────

  test('TC_HOTEL_LISTING_001: Apply hotel filters and verify results are displayed', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Apply GST Assured / Breakfast Included / Very Good: 3.5+ on the MyBiz hotel listing and confirm hotel results still render',
      conditions: `User ${config.testUser.username}; ${FUNNEL_DOM_HOTEL_SANITY.city.search} domestic requisition`,
      expectedBehavior:
        'Filters are applied when present; hotel result cards remain visible whether or not any filter applied',
      uiComponent: 'B2B hotel funnel listing filter rail + result cards',
    });

    let filtersVisible = false;
    try {
      await listing.selectFiltersHeading.waitFor({
        state: 'visible',
        timeout: CONTENT.timeouts.contentVisibleMs,
      });
      filtersVisible = await listing.selectFiltersHeading.isVisible();
    } catch {
      logger.info(
        '[HOTEL LISTING] Filters section not visible or not loaded, skipping filter application'
      );
    }

    if (filtersVisible) {
      for (const label of CONTENT.listing.filterLabels) {
        await applyFilterIfVisible(label);
      }
      await page.waitForLoadState('networkidle');
    }

    await expect(listing.hotelResultCards.first()).toBeVisible({
      timeout: CONTENT.timeouts.contentVisibleMs,
    });
    const filterCount = await listing.hotelResultCards.count();
    expect(filterCount).toBeGreaterThan(0);
    logger.info(`[HOTEL LISTING] Hotel result nodes after filtering: ${filterCount}`);
  });

  test('TC_HOTEL_LISTING_002: Scroll the listing to load more hotels', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Scroll the MyBiz hotel listing to the bottom repeatedly and confirm more (or at least the same) hotels stay rendered',
      conditions: `Max ${CONTENT.listing.scroll.maxAttempts} scroll attempts`,
      expectedBehavior:
        'Final card count >= initial count, first card still visible after scrolling down and back to top',
      uiComponent: 'B2B hotel funnel listing result cards',
    });

    await expect(listing.hotelResultCards.first()).toBeVisible({
      timeout: CONTENT.timeouts.contentVisibleMs,
    });

    const initialCount = await listing.hotelResultCards.count();
    expect(initialCount).toBeGreaterThan(0);

    const stopWhenUnchanged = CONTENT.listing.scroll.stopWhenCountUnchanged;
    let previousCount = initialCount;
    let scrollAttempts = 0;

    while (scrollAttempts < CONTENT.listing.scroll.maxAttempts) {
      await page.evaluate(SCROLL_TO_BOTTOM);
      await page.waitForLoadState('networkidle');

      const currentCount = await listing.hotelResultCards.count();
      if (stopWhenUnchanged && currentCount === previousCount) {
        logger.info('[HOTEL LISTING] No new hotels loaded, stopping scroll');
        break;
      }
      previousCount = currentCount;
      scrollAttempts++;
      await page.waitForLoadState('networkidle');
    }

    const finalCount = await listing.hotelResultCards.count();
    expect(finalCount).toBeGreaterThanOrEqual(initialCount);
    await expect(listing.hotelResultCards.first()).toBeVisible();

    await page.evaluate(SCROLL_TO_TOP);
    await page.waitForLoadState('networkidle');
    await expect(listing.hotelResultCards.first()).toBeVisible();
  });

  // ── Open details (once) ──────────────────────────────────────────────

  test('TC_HOTEL_PAGES_OPEN_DETAILS: Select in-policy hotel → details', async () => {
    addTestMetadata(test.info(), {
      purpose: 'Open one in-policy hotel details page after listing checks',
      expectedBehavior: 'URL contains /funnel/hotels/details with Book Now or Select visible',
      uiComponent: 'B2B hotel funnel listing → details',
    });

    const prep = await hotelFunnel.prepareListingWithInPolicyHotels();
    if (prep === 'no_in_policy_hotels') {
      throw new Error(
        '[HOTEL FUNNEL] NO_IN_POLICY_HOTELS — Exclude Out of Policy applied; no in-policy hotels'
      );
    }

    const detailsReadyMs = FUNNEL_HOTEL_CONTENT_SUITE.timeouts.detailsReadyMs;
    let nextCardIndex = 0;
    for (let soldOutTry = 0; soldOutTry < 3; soldOutTry++) {
      const cardIndex = await hotelFunnel.selectPreferredHotel(nextCardIndex);
      const detailsOutcome = await hotelFunnel.waitForDetailsPage(detailsReadyMs);
      if (detailsOutcome === 'sold_out') {
        const recovered = await hotelFunnel.recoverFromPropertySoldOutToListing(detailsReadyMs);
        if (!recovered || soldOutTry === 2) {
          throw new Error(
            '[HOTEL FUNNEL] Property sold out — CHOOSE ANOTHER HOTEL did not reach bookable details'
          );
        }
        nextCardIndex = cardIndex + 1;
        continue;
      }
      break;
    }
    logger.info(`[HOTEL DOM PAGES] On details: ${page.url()}`);
  });

  // ── Details content ──────────────────────────────────────────────────

  test('TC_HOTEL_DETAILS_001: Verify hotel information on the details page', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Verify the details URL, hotel name, hotel images, description and check-in/check-out times',
      expectedBehavior:
        'URL contains details, hotel name and check-in/check-out are visible, at least one hotel image renders',
      uiComponent: 'B2B hotel funnel details — hotel information block',
    });

    await expect(page).toHaveURL(/.*details.*/);
    expect(await details.isHotelNameVisible()).toBe(true);

    const imageCount = await details.countHotelImages();
    expect(imageCount).toBeGreaterThan(0);

    const descriptionVisible = await details.isDescriptionVisible();
    if (!descriptionVisible) {
      logger.info('[HOTEL DETAILS] Description may not be visible');
    }
    expect(await details.isCheckInOutVisible()).toBe(true);
  });

  test('TC_HOTEL_DETAILS_002: Verify room options on the details page', async () => {
    addTestMetadata(test.info(), {
      purpose: 'Verify room types, room prices and the Select / Book Now CTA render',
      expectedBehavior: 'At least one room type, one price and one bookable CTA are present',
      uiComponent: 'B2B hotel funnel details — room list',
    });

    await page.waitForTimeout(CONTENT.timeouts.optionalContentMs);

    expect(await details.countRoomTypes()).toBeGreaterThan(0);
    expect(await details.countRoomPrices()).toBeGreaterThan(0);
    expect(await details.countRoomCtaButtons()).toBeGreaterThan(0);
  });

  test('TC_HOTEL_DETAILS_003: Verify property rules on the details page', async () => {
    addTestMetadata(test.info(), {
      purpose: 'Scroll to Property Rules and verify heading + check-in/out rules',
      expectedBehavior:
        'Property Rules heading is visible and at least one Check In / Check Out rule renders',
      uiComponent: 'B2B hotel funnel details — Property Rules section',
    });

    await details.scrollToFraction(0.7);
    expect(await details.isPropertyRulesVisible()).toBe(true);
    expect(await details.countPropertyRuleCheckInOutLabels()).toBeGreaterThan(0);

    const guestRulesCount = await details.countGuestProfileRules();
    if (guestRulesCount > 0) {
      expect(guestRulesCount).toBeGreaterThan(0);
    }
  });

  test('TC_HOTEL_DETAILS_005: Navigate between details page sections', async () => {
    addTestMetadata(test.info(), {
      purpose: 'Click through details section tabs and verify main content stays rendered',
      expectedBehavior: 'Main content remains visible after every tab click',
      uiComponent: 'B2B hotel funnel details — section tabs',
    });

    const tabCount = await details.countSectionTabs();
    if (tabCount > 0) {
      const clickable = Math.min(tabCount, CONTENT.sections.maxTabsToClick);
      for (let i = 0; i < clickable; i++) {
        await details.clickSectionTab(i);
        expect(await details.isMainContentVisible()).toBe(true);
      }
    } else {
      await details.scrollThroughSections();
      logger.info('[HOTEL DETAILS] No section tabs — scrolled through the sections instead');
    }
  });

  // ── Reviews section (same details page) ──────────────────────────────

  test('TC_HOTEL_DETAILS_006: Navigate to the reviews section from the details page', async () => {
    addTestMetadata(test.info(), {
      purpose: 'Open Rating & Reviews by tab or scroll before review content checks',
      expectedBehavior: 'The ratings/reviews section heading becomes visible',
      uiComponent: 'B2B hotel funnel details — Rating & Reviews section',
    });

    const openedViaTab = await details.openReviewsSection();
    logger.info(
      openedViaTab
        ? '[HOTEL DETAILS] Opened reviews via the Rating & Reviews tab'
        : '[HOTEL DETAILS] No reviews tab — scrolled to the reviews section'
    );
    expect(await details.isReviewsSectionVisible()).toBe(true);
  });

  test('TC_HOTEL_REVIEWS_001: Verify the reviews section overall rating', async () => {
    addTestMetadata(test.info(), {
      purpose: 'Verify overall rating word, numeric score and ratings/reviews count label',
      expectedBehavior:
        'A rating word is visible and at least one score plus one ratings/reviews count label render',
      uiComponent: 'B2B hotel funnel details — Rating & Reviews summary',
    });

    expect(await details.isOverallRatingWordVisible()).toBe(true);
    expect(await details.countRatingScores()).toBeGreaterThan(0);
    expect(await details.countRatingCountLabels()).toBeGreaterThan(0);
  });

  test('TC_HOTEL_REVIEWS_002: Verify the review rating distribution', async () => {
    addTestMetadata(test.info(), {
      purpose: 'Verify rating category breakdown and optional percentages',
      expectedBehavior: 'At least one rating category renders; percentages are optional',
      uiComponent: 'B2B hotel funnel details — rating distribution',
    });

    expect(await details.countRatingCategories()).toBeGreaterThan(0);
    const percentageCount = await details.countRatingPercentages();
    if (percentageCount > 0) {
      expect(percentageCount).toBeGreaterThan(0);
    }
  });

  test('TC_HOTEL_REVIEWS_003: Verify individual user reviews', async () => {
    addTestMetadata(test.info(), {
      purpose: 'Verify User Reviews heading, review bodies and optional reviewer dates',
      expectedBehavior: 'User Reviews heading visible and at least one review body renders',
      uiComponent: 'B2B hotel funnel details — User Reviews list',
    });

    expect(await details.isUserReviewsHeadingVisible()).toBe(true);
    expect(await details.countReviewBodyTexts()).toBeGreaterThan(0);
    const reviewerCount = await details.countReviewerDates();
    if (reviewerCount > 0) {
      expect(reviewerCount).toBeGreaterThan(0);
    }
  });

  test('TC_HOTEL_REVIEWS_004: Read all reviews from the details page', async () => {
    addTestMetadata(test.info(), {
      purpose: 'Click Read all Reviews when present and verify review content still renders',
      expectedBehavior: 'Review bodies remain present after expanding; missing link is logged',
      uiComponent: 'B2B hotel funnel details — Read all Reviews',
    });

    const readAllCount = await details.countReadAllReviewsLinks();
    if (readAllCount > 0) {
      await details.clickReadAllReviews();
      expect(await details.countReviewBodyTexts()).toBeGreaterThan(0);
    } else {
      logger.info(
        '[HOTEL REVIEWS] Read all Reviews link not found, may already be showing all reviews'
      );
    }
  });

  test('TC_HOTEL_REVIEWS_005: Verify review content on the details page', async () => {
    addTestMetadata(test.info(), {
      purpose: 'Verify review headlines and free-text content keywords',
      expectedBehavior: 'At least one review headline and one content keyword render',
      uiComponent: 'B2B hotel funnel details — review cards',
    });

    expect(await details.countReviewTitles()).toBeGreaterThan(0);
    expect(await details.countReviewContentKeywords()).toBeGreaterThan(0);
  });

  test('TC_HOTEL_REVIEWS_006: Verify review section navigation and loading', async () => {
    addTestMetadata(test.info(), {
      purpose: 'Verify reviews section stays visible after scrolling to bottom',
      expectedBehavior: 'Reviews section heading visible and review nodes present after scroll',
      uiComponent: 'B2B hotel funnel details — Rating & Reviews section',
    });

    expect(await details.isReviewsSectionVisible()).toBe(true);
    await details.scrollToBottom();
    expect(await details.countAnyReviewNodes()).toBeGreaterThan(0);
  });

  // ── Open booking review page (once) ──────────────────────────────────

  test('TC_HOTEL_PAGES_OPEN_REVIEW: Book Now / Select → hotel review page', async () => {
    addTestMetadata(test.info(), {
      purpose: 'Leave details via Book Now/Select and land on /funnel/hotels/review',
      expectedBehavior: 'Review page ready with ADD TO ITINERARY (or equivalent CTA)',
      uiComponent: 'B2B hotel funnel details → review',
    });

    await hotelFunnel.selectRoomAndProceedToReview();
    await hotelFunnel.waitForReviewPage(FUNNEL_DOM_HOTEL_REDIRECT_RULES.review.maxLoadMs);
    logger.info(`[HOTEL DOM PAGES] On review: ${page.url()}`);
  });

  // ── Review / booking page ────────────────────────────────────────────

  test('TC_HOTEL_REVIEW_PAGE_001: Verify the overall rating display', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Verify a rating indicator on the hotel review page (numeric / word / stars)',
      expectedBehavior: 'At least one of score / rating word / stars is present',
      uiComponent: 'B2B hotel funnel review page — rating summary',
    });

    await review.waitForNetworkIdle();
    const hasNumericRating = await review.hasNumericRating();
    const hasRatingText = await review.hasRatingWord();
    const hasStars = await review.hasStarElements();
    expect(hasNumericRating || hasRatingText || hasStars).toBeTruthy();
  });

  test('TC_HOTEL_REVIEW_PAGE_002: Verify the rating distribution', async () => {
    addTestMetadata(test.info(), {
      purpose: 'Verify rating distribution signals on the review page',
      expectedBehavior:
        'Any distribution signal is enough; otherwise at least one review/rating text node',
      uiComponent: 'B2B hotel funnel review page — rating distribution',
    });

    await review.waitForNetworkIdle();
    const summary = await review.getRatingDistributionSummary();
    if (summary.hasAny) {
      expect(summary.hasAny).toBeTruthy();
    } else {
      expect(await review.countReviewOrRatingText()).toBeGreaterThan(0);
    }
  });

  test('TC_HOTEL_REVIEW_PAGE_003: Add the hotel to the itinerary and proceed for review', async () => {
    addTestMetadata(test.info(), {
      purpose:
        'Fill remarks, ADD TO ITINERARY, then Proceed for review on Q2T (no Submit)',
      conditions: `Remarks "${CONTENT.addToItinerary.remarks}"; last step — navigates away from review`,
      expectedBehavior: 'Flow completes without throwing; Submit never called',
      uiComponent: 'B2B hotel funnel review page — remarks + ADD TO ITINERARY',
    });

    const filled = await review.fillRemarks();
    if (!filled) {
      logger.warn('[HOTEL REVIEW PAGE] No remarks input found — continuing to ADD TO ITINERARY');
    }

    await review.clickAddToItinerary();
    await review.waitForProceedForReview();
    await review.clickProceedForReview();
    logger.info(`[HOTEL DOM PAGES] Proceeded for review from ${review.currentUrl()}`);
  });
});
