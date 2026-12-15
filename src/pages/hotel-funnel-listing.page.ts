/**
 * MyBiz Hotel Funnel — listing → details → review → ADD TO ITINERARY
 * MCP + B2B-Hotels-CBackend (fare-details-section.service.ts):
 * - listing: div.cardLayout
 * - details: Select room → /funnel/hotels/review
 * - review CTA: ADD TO ITINERARY (selectNeeded) | COMPLETE BOOKING | SEND REQUEST (RTB)
 */

import { Page, Response } from '@playwright/test';
import { API_ENDPOINTS } from '../config/constants';
import { FUNNEL_DOM_HOTEL_SANITY, FUNNEL_DOM_HOTEL_REDIRECT_RULES } from '../config/funnel-test-data';
import { createB2BHotelFunnelLocators, B2BHotelFunnelLocators } from '../config/funnel-locators';
import {
  fillB2BTravellerExpandedForm,
  hasTravellerValidationErrors,
  selectFirstSavedTraveller,
  travellerFormRoot,
} from '../utils/funnel-traveller-form-fill';
import { handleConfirmRoomPopup } from '../utils/modal-handlers';
import {
  assertNoFunnelPageBreak,
  waitForReadyOrFailPageBreak,
  FunnelApiFailureTracker,
} from '../utils/funnel-page-break';
import logger from '../utils/logger';
import { T, PAUSE } from '../config/timeouts';

/** Listing → review outcome (no_in_policy = stop at listing, do not book) */
export type HotelSelectThroughReviewOutcome = 'review_ready' | 'no_in_policy_hotels';

export class HotelFunnelListingPage {
  private readonly loc: B2BHotelFunnelLocators;
  private lastReviewComponentResponse: Response | null = null;

  constructor(private readonly page: Page) {
    this.loc = createB2BHotelFunnelLocators(page);
  }

  /**
   * Wait for hotel cards, OR fail-fast on page-break with CB vs UI classification.
   */
  async waitForListingPage(timeoutMs = T.slow): Promise<void> {
    await this.page.waitForURL(/\/funnel\/hotels\/listing/, { timeout: timeoutMs });
    logger.info(`[HOTEL FUNNEL] On listing: ${this.page.url()}`);

    await this.page
      .waitForResponse(
        (res) =>
          res.url().includes(API_ENDPOINTS.HOTEL_FUNNEL_SEARCH) && res.status() === 200,
        { timeout: Math.min(timeoutMs, T.page) }
      )
      .catch(() => null);

    await waitForReadyOrFailPageBreak(
      this.page,
      'hotels/listing',
      async () => this.loc.hotelCards.first().isVisible({ timeout: T.probeFast }).catch(() => false),
      timeoutMs
    );
    const count = await this.loc.hotelCards.count();
    logger.info(`[HOTEL FUNNEL] ${count} hotel card(s) visible`);
  }

  /** True when listing shows empty / No Hotels Available */
  private async isListingEmpty(): Promise<boolean> {
    if (await this.loc.noHotelsAvailable.isVisible({ timeout: T.probe }).catch(() => false)) {
      return true;
    }
    return (await this.loc.hotelCards.count()) === 0;
  }

  /** True when every visible card (sample) is tagged OUT OF POLICY */
  private async areAllVisibleHotelsOutOfPolicy(): Promise<boolean> {
    const count = await this.loc.hotelCards.count();
    if (count === 0) return false;
    const n = Math.min(count, 12);
    let oop = 0;
    for (let i = 0; i < n; i++) {
      const text = ((await this.loc.hotelCards.nth(i).innerText().catch(() => '')) ?? '').toUpperCase();
      if (text.includes('OUT OF POLICY')) oop++;
    }
    return oop === n;
  }

  /**
   * Click "Exclude Out of Policy Hotels" toggle (B2B EX_OOP_HOTELS).
   * Returns true if toggle was found (already on or just clicked).
   */
  async applyExcludeOutOfPolicyHotelsFilter(): Promise<boolean> {
    const label = this.loc.excludeOutOfPolicyLabel;
    if (!(await label.isVisible({ timeout: T.probeLong }).catch(() => false))) {
      logger.warn('[HOTEL FUNNEL] Exclude Out of Policy Hotels toggle not on filter rail');
      return false;
    }

    const checkbox = this.loc.excludeOutOfPolicyCheckbox;
    const urlAlready =
      /EX_OOP_HOTELS[=:]true/i.test(this.page.url()) ||
      /customFtr=[^&]*EX_OOP_HOTELS[^&]*true/i.test(this.page.url());
    const checked = await checkbox.isChecked().catch(() => false);
    if (checked || urlAlready) {
      logger.info('[HOTEL FUNNEL] Exclude Out of Policy Hotels already ON');
      return true;
    }

    const searchWait = this.page
      .waitForResponse(
        (res) =>
          res.url().includes(API_ENDPOINTS.HOTEL_FUNNEL_SEARCH) &&
          (res.request().method() === 'GET' || res.request().method() === 'POST'),
        { timeout: T.page }
      )
      .catch(() => null);

    if (await checkbox.isVisible({ timeout: T.probe }).catch(() => false)) {
      await checkbox.click({ force: true });
    } else {
      await label.click();
    }
    logger.info('[HOTEL FUNNEL] Clicked Exclude Out of Policy Hotels toggle');
    await searchWait;
    await this.page.waitForTimeout(PAUSE.long);
    return true;
  }

  /**
   * When listing empty / all OOP / no eligible cards: turn on Exclude Out of Policy.
   * If still no hotels → stop (no details/booking).
   */
  async prepareListingWithInPolicyHotels(): Promise<'ok' | 'no_in_policy_hotels'> {
    const needsFilter =
      (await this.isListingEmpty()) ||
      (await this.areAllVisibleHotelsOutOfPolicy()) ||
      (await this.getEligibleHotelCardIndices()).length === 0;

    if (needsFilter) {
      logger.info(
        '[HOTEL FUNNEL] No usable in-policy hotels yet — applying Exclude Out of Policy Hotels filter'
      );
      await this.applyExcludeOutOfPolicyHotelsFilter();
    }

    if (await this.isListingEmpty()) {
      logger.warn(
        '[HOTEL FUNNEL] NO_IN_POLICY_HOTELS — no hotels after Exclude Out of Policy; stopping at listing'
      );
      return 'no_in_policy_hotels';
    }

    const eligible = await this.getEligibleHotelCardIndices();
    if (eligible.length === 0) {
      logger.warn(
        '[HOTEL FUNNEL] NO_IN_POLICY_HOTELS — cards present but none eligible after filter; stopping at listing'
      );
      return 'no_in_policy_hotels';
    }

    logger.info(`[HOTEL FUNNEL] In-policy listing ready — ${eligible.length} eligible card(s)`);
    return 'ok';
  }

  /**
   * Prefer goSTOPS (capture-proven); include hostel/dorm — do not skip.
   * Click hotel name title (.font-bold.text-xl) — NOT "View Distance" (opens office modal).
   * Source: B2B-Hotels-CBackend hotel-highlight.task.ts
   */
  async selectPreferredHotel(startIndex = 0): Promise<number> {
    const indices = await this.getEligibleHotelCardIndices();
    if (indices.length === 0) {
      throw new Error('No eligible hotel cards on listing');
    }

    const prefer = FUNNEL_DOM_HOTEL_REDIRECT_RULES.detailsFlow.preferNameIncludes ?? [];
    const preferredFirst: number[] = [];
    const rest: number[] = [];
    for (const i of indices) {
      if (i < startIndex) {
        continue;
      }
      const text = ((await this.loc.hotelCards.nth(i).innerText().catch(() => '')) ?? '').toUpperCase();
      if (prefer.some((p) => text.includes(String(p).toUpperCase()))) {
        preferredFirst.push(i);
      } else {
        rest.push(i);
      }
    }

    const ordered = [...preferredFirst, ...rest];
    const errors: string[] = [];

    for (const i of ordered) {
      const card = this.loc.hotelCards.nth(i);
      await card.scrollIntoViewIfNeeded();

      const title = this.loc.hotelCardTitle(card);
      const titleVisible = await title.isVisible({ timeout: T.probe }).catch(() => false);
      const clickTarget = titleVisible ? title : card;
      const label = titleVisible
        ? ((await title.innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
        : ((await card.innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);

      if (!titleVisible) {
        logger.warn(
          `[HOTEL FUNNEL] Card #${i + 1}: hotel title (.font-bold.text-xl) missing — avoid View Distance; trying card click`
        );
      }

      try {
        await clickTarget.click({ timeout: T.probeLong });
        logger.info(
          `[HOTEL FUNNEL] Clicked hotel ${titleVisible ? 'title' : 'card'} #${i + 1}: ${label}`
        );

        const opened = await this.waitForDetailsNavigationOrSoldOut(T.page);
        if (opened === 'sold_out') {
          await this.recoverFromPropertySoldOutToListing();
          errors.push(`card#${i + 1} "${label}": property sold out`);
          logger.warn(
            `[HOTEL FUNNEL] Card #${i + 1} sold out — CHOOSE ANOTHER HOTEL → listing, try next card`
          );
          continue;
        }
        if (opened === 'timeout') {
          throw new Error('Hotel details URL did not load and sold-out screen not shown');
        }

        logger.info(`[HOTEL FUNNEL] On details: ${this.page.url()}`);
        return i;
      } catch (err) {
        if (await this.recoverFromPropertySoldOutToListing().catch(() => false)) {
          errors.push(`card#${i + 1} "${label}": property sold out`);
          logger.warn(`[HOTEL FUNNEL] Card #${i + 1} sold out (recovered to listing) — try next`);
          continue;
        }
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`card#${i + 1} "${label}": ${msg.split('\n')[0]}`);
        logger.warn(
          `[HOTEL FUNNEL] Card #${i + 1} did not open details (still listing?) — try next. ${msg.split('\n')[0]}`
        );
        // Close distance modal if View Distance was hit
        await this.page.keyboard.press('Escape').catch(() => null);
        await this.page
          .getByRole('button', { name: /^(CLOSE|Close|OKAY|OK)$/i })
          .first()
          .click({ timeout: T.probe })
          .catch(() => null);
        if (!/\/funnel\/hotels\/listing/.test(this.page.url())) {
          throw err;
        }
      }
    }

    throw new Error(
      `No hotel opened /funnel/hotels/details after trying ${ordered.length} card(s). ` +
        `Likely clicked View Distance instead of title. Attempts:\n` +
        errors.map((e, n) => `  ${n + 1}. ${e}`).join('\n')
    );
  }

  private async getEligibleHotelCardIndices(): Promise<number[]> {
    const count = await this.loc.hotelCards.count();
    const indices: number[] = [];
    const skipHostel = FUNNEL_DOM_HOTEL_REDIRECT_RULES.detailsFlow.skipHostelCards;
    for (let i = 0; i < Math.min(count, 15); i++) {
      const card = this.loc.hotelCards.nth(i);
      if (!(await card.isVisible({ timeout: T.probe }).catch(() => false))) {
        continue;
      }
      const text = ((await card.innerText().catch(() => '')) ?? '').toUpperCase();
      if (skipHostel && (text.includes('HOSTEL') || text.includes('DORM'))) {
        logger.info(`[HOTEL FUNNEL] Skip card #${i + 1} (hostel/dorm)`);
        continue;
      }
      indices.push(i);
    }
    return indices;
  }

  /** After opening a hotel card — details URL, sold-out screen, or timeout. */
  private async waitForDetailsNavigationOrSoldOut(timeoutMs: number): Promise<
    'details' | 'sold_out' | 'timeout'
  > {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (await this.isPropertySoldOutVisible()) {
        return 'sold_out';
      }
      if (/\/funnel\/hotels\/details/.test(this.page.url())) {
        return 'details';
      }
      await this.page.waitForTimeout(PAUSE.short);
    }
    if (await this.isPropertySoldOutVisible()) {
      return 'sold_out';
    }
    if (/\/funnel\/hotels\/details/.test(this.page.url())) {
      return 'details';
    }
    return 'timeout';
  }

  /** Returns true when sold-out was handled and listing is ready for the next card. */
  private async handleSoldOutDuringHotelAttempt(cardIndex: number, err: unknown): Promise<boolean> {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes('PROPERTY_SOLD_OUT') && !(await this.isPropertySoldOutVisible())) {
      return false;
    }
    const recovered = await this.recoverFromPropertySoldOutToListing();
    if (!recovered) {
      return false;
    }
    logger.warn(`[HOTEL FUNNEL] Sold out during book/review on card #${cardIndex + 1} — retry next hotel`);
    return true;
  }

  private async isPropertySoldOutVisible(): Promise<boolean> {
    const message = await this.loc.propertySoldOutMessage
      .isVisible({ timeout: T.probeFast })
      .catch(() => false);
    if (!message) {
      return false;
    }
    return this.loc.chooseAnotherHotelButton.isVisible({ timeout: T.probeFast }).catch(() => false);
  }

  /**
   * Sold-out inventory is expected in UAT — not FUNNEL_PAGE_BREAK.
   * Clicks CHOOSE ANOTHER HOTEL and waits for listing cards again.
   */
  async recoverFromPropertySoldOutToListing(timeoutMs = T.slow): Promise<boolean> {
    if (!(await this.isPropertySoldOutVisible())) {
      return false;
    }
    logger.info('[HOTEL FUNNEL] Property sold out — clicking CHOOSE ANOTHER HOTEL');
    await this.loc.chooseAnotherHotelButton.click({ timeout: T.probeLong });
    await this.waitForListingPage(timeoutMs);
    return true;
  }

  async waitForDetailsPage(timeoutMs = T.slow): Promise<'ready' | 'sold_out'> {
    const nav = await this.waitForDetailsNavigationOrSoldOut(Math.min(timeoutMs, T.page));
    if (nav === 'sold_out') {
      return 'sold_out';
    }
    if (nav === 'timeout') {
      await this.page.waitForURL(/\/funnel\/hotels\/details/, { timeout: timeoutMs }).catch(() => null);
    }

    const tracker = new FunnelApiFailureTracker();
    tracker.attach(this.page);
    const started = Date.now();
    const pollMs = PAUSE.short;
    try {
      while (Date.now() - started < timeoutMs) {
        await assertNoFunnelPageBreak(this.page, 'hotels/details', tracker);
        if (await this.isPropertySoldOutVisible()) {
          return 'sold_out';
        }
        const cta = this.loc.bookNow.or(this.loc.selectRoom).first();
        if (await cta.isVisible({ timeout: T.probeFast }).catch(() => false)) {
          logger.info('[HOTEL FUNNEL] Details ready (Book Now or Select visible)');
          return 'ready';
        }
        await this.page.waitForTimeout(pollMs);
      }
      if (await this.isPropertySoldOutVisible()) {
        return 'sold_out';
      }
      await assertNoFunnelPageBreak(this.page, 'hotels/details', tracker);
      throw new Error(
        `[FUNNEL_WAIT_TIMEOUT] step=hotels/details Book Now/Select not visible within ${timeoutMs}ms ` +
          `(no sold-out screen). cb=${tracker.format()} | URL=${this.page.url()}`
      );
    } finally {
      tracker.detach(this.page);
    }
  }

  /**
   * Listing → details → review until ADD TO ITINERARY ready.
   * If no in-policy hotels (after Exclude Out of Policy toggle) → stop at listing.
   * On review-component HTTP 500 / shimmer timeout: next hotel card (UAT Olivia CB flaky).
   */
  async selectHotelThroughReviewReady(): Promise<HotelSelectThroughReviewOutcome> {
    const prep = await this.prepareListingWithInPolicyHotels();
    if (prep === 'no_in_policy_hotels') {
      return 'no_in_policy_hotels';
    }

    const maxAttempts = FUNNEL_DOM_HOTEL_REDIRECT_RULES.detailsFlow.maxHotelAttempts;
    const attemptErrors: string[] = [];
    let nextStart = 0;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      logger.info(`[HOTEL FUNNEL] Hotel→review attempt ${attempt}/${maxAttempts} (startCard≥${nextStart})`);

      let cardIndex: number;
      try {
        cardIndex = await this.selectPreferredHotel(nextStart);
      } catch (err) {
        // One more chance: apply OOP exclude then retry from start
        if (attempt === 1) {
          logger.warn(
            `[HOTEL FUNNEL] selectPreferredHotel failed — retry after Exclude Out of Policy: ${
              err instanceof Error ? err.message : err
            }`
          );
          await this.applyExcludeOutOfPolicyHotelsFilter();
          if (await this.isListingEmpty()) {
            return 'no_in_policy_hotels';
          }
          nextStart = 0;
          continue;
        }
        throw err;
      }
      nextStart = cardIndex + 1;

      const detailsOutcome = await this.waitForDetailsPage(T.slow);
      if (detailsOutcome === 'sold_out') {
        const recovered = await this.recoverFromPropertySoldOutToListing();
        if (!recovered) {
          throw new Error('[HOTEL FUNNEL] Sold-out screen visible but CHOOSE ANOTHER HOTEL did not return to listing');
        }
        attemptErrors.push(`card#${cardIndex + 1}: property sold out (inventory)`);
        logger.warn(`[HOTEL FUNNEL] Sold out on card #${cardIndex + 1} — retry next hotel`);
        if (attempt === maxAttempts) {
          break;
        }
        continue;
      }

      try {
        await this.selectRoomAndProceedToReview();
      } catch (bookErr) {
        if (await this.handleSoldOutDuringHotelAttempt(cardIndex, bookErr)) {
          attemptErrors.push(`card#${cardIndex + 1}: property sold out during book/review`);
          if (attempt === maxAttempts) {
            break;
          }
          continue;
        }
        throw bookErr;
      }

      let result: { ok: true } | { ok: false; error: string; hotelId: string | null };
      try {
        result = await this.waitForReviewPageResult(FUNNEL_DOM_HOTEL_REDIRECT_RULES.review.maxLoadMs);
      } catch (reviewErr) {
        if (await this.handleSoldOutDuringHotelAttempt(cardIndex, reviewErr)) {
          attemptErrors.push(`card#${cardIndex + 1}: property sold out during book/review`);
          if (attempt === maxAttempts) {
            break;
          }
          continue;
        }
        throw reviewErr;
      }
      if (result.ok) {
        logger.info(`[HOTEL FUNNEL] Review ready on attempt ${attempt} (card #${cardIndex + 1})`);
        return 'review_ready';
      }

      const errLine = `card#${cardIndex + 1} hotelId=${result.hotelId ?? '?'} → ${result.error}`;
      attemptErrors.push(errLine);
      logger.warn(`[HOTEL FUNNEL] Review failed attempt ${attempt}: ${errLine}`);

      if (attempt === maxAttempts) {
        break;
      }

      await this.navigateBackToListingAfterFailedReview();
    }

    throw new Error(
      `[HOTEL REVIEW] All ${maxAttempts} hotel attempts failed (CB/UI). Attempts:\n` +
        attemptErrors.map((e, i) => `  ${i + 1}. ${e}`).join('\n')
    );
  }

  /** Rebuild listing URL from review/details query — drop hotel-specific params */
  private async navigateBackToListingAfterFailedReview(): Promise<void> {
    const current = new URL(this.page.url());
    const listing = new URL(current.toString());
    listing.pathname = listing.pathname.replace(/\/(review|details)(\/|$)/, '/listing$2');
    for (const key of ['hotelId', 'roomCriteria', 'searchText', 'blockId', 'selectedRoomId']) {
      listing.searchParams.delete(key);
    }

    logger.info(`[HOTEL FUNNEL] Back to listing after failed review: ${listing.toString()}`);
    await this.page.goto(listing.toString(), { waitUntil: 'domcontentloaded', timeout: T.page });
    await this.waitForListingPage(T.slow);
  }

  /**
   * Codegen capture: Book Now → review (also Select).
   * Optional "Confirm this room?" may paint *after* Book Now — poll CONTINUE BOOKING
   * while waiting for /funnel/hotels/review (fixes race that left modal stuck).
   * FUNNEL_DYNAMIC: if still stuck, reuse existing pause/guide (no new debug flow).
   */
  async selectRoomAndProceedToReview(): Promise<void> {
    const maxMs = FUNNEL_DOM_HOTEL_REDIRECT_RULES.review.maxLoadMs;
    const reviewApi = API_ENDPOINTS.HOTEL_FUNNEL_REVIEW_COMPONENT;

    const reviewResponsePromise = this.page
      .waitForResponse((res) => res.url().includes(reviewApi), { timeout: maxMs })
      .catch(() => null);

    if (await this.loc.bookNow.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await this.loc.bookNow.scrollIntoViewIfNeeded();
      await this.loc.bookNow.click();
      logger.info('[HOTEL FUNNEL] Clicked Book Now (codegen path)');
    } else {
      await this.loc.selectRoom.first().scrollIntoViewIfNeeded();
      await this.loc.selectRoom.first().click();
      logger.info('[HOTEL FUNNEL] Clicked Select on room');
    }

    // Race: Confirm this room often appears after Book Now, not within first 4s.
    // Keep dismissing while still on details; stop when review URL loads.
    const deadline = Date.now() + maxMs;
    let confirmAttempts = 0;
    while (Date.now() < deadline) {
      if (/\/funnel\/hotels\/review/.test(this.page.url())) {
        break;
      }
      if (await this.isPropertySoldOutVisible()) {
        throw new Error('PROPERTY_SOLD_OUT: inventory closed while opening review');
      }

      const dismissed = await handleConfirmRoomPopup(this.page, T.probe);
      if (dismissed) {
        confirmAttempts = 0;
      } else if (
        await this.page.getByText(/Confirm this room\?/i).first().isVisible({ timeout: T.probeFast }).catch(() => false)
      ) {
        confirmAttempts += 1;
        logger.warn(
          `[HOTEL FUNNEL] Confirm this room still visible (attempt ${confirmAttempts}) — retry CONTINUE BOOKING`
        );
        // Existing dynamic debugger: pause so user can click / guide (same as FUNNEL_DYNAMIC freezes)
        if (process.env.FUNNEL_DYNAMIC === 'true' && confirmAttempts >= 3) {
          logger.info(
            '[HOTEL GUIDE USER] Stuck on Confirm this room — click CONTINUE BOOKING then Resume Inspector'
          );
          await this.page.pause();
          confirmAttempts = 0;
        }
      }

      await this.page.waitForTimeout(PAUSE.short);
    }

    if (await this.isPropertySoldOutVisible()) {
      throw new Error('PROPERTY_SOLD_OUT: inventory closed while opening review');
    }

    try {
      await this.page.waitForURL(/\/funnel\/hotels\/review/, { timeout: T.page });
    } catch (urlErr) {
      if (await this.isPropertySoldOutVisible()) {
        throw new Error('PROPERTY_SOLD_OUT: inventory closed while opening review');
      }
      throw urlErr;
    }
    this.lastReviewComponentResponse = await reviewResponsePromise;
    logger.info(`[HOTEL FUNNEL] On review: ${this.page.url()}`);
  }

  async waitForReviewPage(
    timeoutMs = FUNNEL_DOM_HOTEL_REDIRECT_RULES.review.maxLoadMs
  ): Promise<void> {
    const result = await this.waitForReviewPageResult(timeoutMs);
    if (!result.ok) {
      throw new Error(result.error);
    }
  }

  /**
   * Wait for review CTA up to maxLoadMs (1:30). Shimmer OK until then.
   * CB HTTP ≥400 → fail fast after cbHttpFailFastMs (retry next hotel).
   * Title "Review your Selection" alone is NOT stuck.
   */
  async waitForReviewPageResult(
    timeoutMs = FUNNEL_DOM_HOTEL_REDIRECT_RULES.review.maxLoadMs
  ): Promise<{ ok: true } | { ok: false; error: string; hotelId: string | null }> {
    await this.page.waitForURL(/\/funnel\/hotels\/review/, { timeout: T.page });
    const hotelId = this.hotelIdFromUrl();

    const reviewApiTracker = new FunnelApiFailureTracker();
    reviewApiTracker.attach(this.page);
    try {
      await assertNoFunnelPageBreak(this.page, 'hotels/review', reviewApiTracker);
    } catch (e) {
      reviewApiTracker.detach(this.page);
      throw e;
    }

    if (await this.isReviewCtaVisible(T.probe)) {
      reviewApiTracker.detach(this.page);
      await this.logReviewReady();
      return { ok: true };
    }

    const reviewApi = API_ENDPOINTS.HOTEL_FUNNEL_REVIEW_COMPONENT;
    const templateApi = API_ENDPOINTS.HOTEL_FUNNEL_REVIEW_TEMPLATE;
    const cbFailFastMs = FUNNEL_DOM_HOTEL_REDIRECT_RULES.review.cbHttpFailFastMs;
    const started = Date.now();
    const pollMs = PAUSE.long;

    let reviewResponse = this.lastReviewComponentResponse;
    let templateStatus: number | null = null;
    let reviewBodySnippet = '';

    const onResponse = (res: Response) => {
      const url = res.url();
      if (!reviewResponse && url.includes(reviewApi)) {
        reviewResponse = res;
      }
      if (url.includes(templateApi)) {
        templateStatus = res.status();
      }
    };
    this.page.on('response', onResponse);

    try {
      while (Date.now() - started < timeoutMs) {
        await assertNoFunnelPageBreak(this.page, 'hotels/review', reviewApiTracker);

        if (await this.isReviewCtaVisible(500)) {
          this.lastReviewComponentResponse = null;
          await this.logReviewReady();
          return { ok: true };
        }

        if (reviewResponse && reviewResponse.status() >= 400) {
          const status = reviewResponse.status();
          if (!reviewBodySnippet) {
            reviewBodySnippet = await this.safeResponseSnippet(reviewResponse);
          }
          // Confirmed CB error — wait briefly then fail this hotel (caller retries next)
          if (Date.now() - started >= cbFailFastMs) {
            return {
              ok: false,
              hotelId,
              error: this.buildReviewTimeoutError({
                elapsedMs: Date.now() - started,
                maxMs: timeoutMs,
                kind: 'CB_HTTP',
                detail:
                  `review-component HTTP ${status} from B2B-Hotels-CBackend — CB did not return usable review data. ` +
                  `UI stays on shimmer; CTA cannot render. body=${reviewBodySnippet || 'n/a'}`,
                reviewStatus: status,
                templateStatus,
                hotelId,
                shimmering: true,
              }),
            };
          }
        }

        await this.page.waitForTimeout(pollMs);
      }
    } finally {
      this.page.off('response', onResponse);
      this.lastReviewComponentResponse = null;
      reviewApiTracker.detach(this.page);
    }

    const elapsedMs = Date.now() - started;
    const shimmering = await this.isReviewShimmerVisible();
    const hasHotelInfo = await this.loc.hotelInformation.isVisible({ timeout: T.probeFast }).catch(() => false);
    const hasPrice = await this.loc.priceBreakup.isVisible({ timeout: T.probeFast }).catch(() => false);

    if (!reviewResponse) {
      return {
        ok: false,
        hotelId,
        error: this.buildReviewTimeoutError({
          elapsedMs,
          maxMs: timeoutMs,
          kind: 'CB_NO_RESPONSE',
          detail:
            `review-component (${reviewApi}) did not respond within ${Math.round(timeoutMs / 1000)}s` +
            (templateStatus != null ? ` (review/template HTTP ${templateStatus})` : '') +
            `. Downstream CB (B2B-Hotels-CBackend) — no review payload.` +
            (shimmering ? ' UI stayed on shimmer.' : ''),
          reviewStatus: null,
          templateStatus,
          hotelId,
          shimmering,
        }),
      };
    }

    const status = reviewResponse.status();
    if (!reviewBodySnippet) {
      reviewBodySnippet = await this.safeResponseSnippet(reviewResponse);
    }

    if (status >= 400) {
      return {
        ok: false,
        hotelId,
        error: this.buildReviewTimeoutError({
          elapsedMs,
          maxMs: timeoutMs,
          kind: 'CB_HTTP',
          detail: `review-component HTTP ${status} — CB error. body=${reviewBodySnippet || 'n/a'}`,
          reviewStatus: status,
          templateStatus,
          hotelId,
          shimmering,
        }),
      };
    }

    return {
      ok: false,
      hotelId,
      error: this.buildReviewTimeoutError({
        elapsedMs,
        maxMs: timeoutMs,
        kind: 'UI_RENDER',
        detail:
          `review-component HTTP ${status} OK from CB, but review CTA never appeared within ${Math.round(timeoutMs / 1000)}s. ` +
          `Likely B2B-Shopfront render (shimmer stuck / missing buttonAction). ` +
          `hotelInfo=${hasHotelInfo} priceBreakup=${hasPrice} shimmer=${shimmering}.`,
        reviewStatus: status,
        templateStatus,
        hotelId,
        shimmering,
      }),
    };
  }

  private hotelIdFromUrl(): string | null {
    try {
      return new URL(this.page.url()).searchParams.get('hotelId');
    } catch {
      return null;
    }
  }

  private async safeResponseSnippet(res: Response): Promise<string> {
    try {
      const text = await res.text();
      return text.replace(/\s+/g, ' ').slice(0, 180);
    } catch {
      return '';
    }
  }

  private async logReviewReady(): Promise<void> {
    const label = ((await this.loc.reviewCta.textContent().catch(() => '')) ?? '').trim();
    logger.info(`[HOTEL FUNNEL] Review page ready (CTA: ${label})`);
  }

  private async isReviewCtaVisible(timeoutMs: number): Promise<boolean> {
    return this.loc.reviewCta.isVisible({ timeout: timeoutMs }).catch(() => false);
  }

  private async isReviewShimmerVisible(): Promise<boolean> {
    if (await this.loc.reviewShimmer.isVisible({ timeout: T.probeFast }).catch(() => false)) {
      return true;
    }
    if (await this.loc.reviewSkeleton.isVisible({ timeout: T.probeFast }).catch(() => false)) {
      return true;
    }
    const hasPrice = await this.loc.priceBreakup.isVisible({ timeout: T.probeFast }).catch(() => false);
    const hasCta = await this.isReviewCtaVisible(300);
    return !hasPrice && !hasCta;
  }

  private buildReviewTimeoutError(opts: {
    elapsedMs: number;
    maxMs: number;
    kind: 'CB_NO_RESPONSE' | 'CB_HTTP' | 'UI_RENDER';
    detail: string;
    reviewStatus: number | null;
    templateStatus: number | null;
    hotelId?: string | null;
    shimmering?: boolean;
  }): string {
    const elapsedSec = (opts.elapsedMs / 1000).toFixed(1);
    const maxSec = Math.round(opts.maxMs / 1000);
    return (
      `[HOTEL REVIEW TIMEOUT ${maxSec}s] ${opts.kind}: ${opts.detail} ` +
      `elapsed=${elapsedSec}s hotelId=${opts.hotelId ?? 'n/a'} reviewStatus=${opts.reviewStatus ?? 'none'} ` +
      `templateStatus=${opts.templateStatus ?? 'none'} shimmer=${opts.shimmering ?? 'n/a'} ` +
      `URL=${this.page.url()}`
    );
  }

  async completeTravellerAndCompleteBooking(): Promise<void> {
    await this.addTravellerIfNeeded();
    await this.fillTravellerDetails();
    await this.fillPrimaryTravellerMobileIfNeeded();
    await this.fillBookingContactDetails();
    await this.setPrimaryTravellerIfNeeded();
    await this.assertTravellerFieldsFilled();
    await this.clickAddToItineraryAndReturnToQ2T();
  }

  private async addTravellerIfNeeded(): Promise<void> {
    const addedStatus = this.loc.travellerAddedCounter;
    const statusText = ((await addedStatus.textContent().catch(() => '')) ?? '').trim();

    if (/\b[1-9]\d*\s*\/\s*\d+\s+added\b/i.test(statusText)) {
      logger.info(`[HOTEL FUNNEL] Traveller already added: ${statusText}`);
      return;
    }
    if (await travellerFormRoot(this.page).isVisible({ timeout: T.probe }).catch(() => false)) {
      return;
    }
    // Capture/codegen: prefilled primary guest + ADD TO ITINERARY — no ul.optnsCtr
    const primarySection = this.page.getByText(/PRIMARY TRAVELLER INFORMATION/i).first();
    if (await primarySection.isVisible({ timeout: T.probe }).catch(() => false)) {
      logger.info('[HOTEL FUNNEL] PRIMARY TRAVELLER INFORMATION present — skip pax list');
      return;
    }
    if (await this.isReviewCtaVisible(T.probe)) {
      const listVisible = await this.loc.travellerOptionsList
        .isVisible({ timeout: T.probe })
        .catch(() => false);
      if (!listVisible) {
        logger.info('[HOTEL FUNNEL] Review CTA ready + no optnsCtr — skip traveller select');
        return;
      }
    }

    const listVisible = await this.loc.travellerOptionsList
      .isVisible({ timeout: T.probeLong })
      .catch(() => false);
    if (!listVisible) {
      logger.info('[HOTEL FUNNEL] No traveller pax list — proceeding to ADD TO ITINERARY');
      return;
    }

    await this.page.getByText(/^Traveller Details$/i).first().scrollIntoViewIfNeeded().catch(() => null);
    await selectFirstSavedTraveller(
      this.page,
      this.loc.travellerPaxSelectorLabel.first(),
      this.loc.travellerOptionsList
    );
  }

  private async fillTravellerDetails(): Promise<void> {
    const data = {
      ...FUNNEL_DOM_HOTEL_SANITY.traveller,
      passportNo: 'Z9876543' as const,
      passportCountry: 'India' as const,
      passportExpiry: { day: '15' as const, month: 'Jan' as const, year: '2030' as const },
    };
    // DOM hotel review often shows PRIMARY TRAVELLER INFORMATION (prefilled) — flight pax form may be absent
    if (!(await travellerFormRoot(this.page).isVisible({ timeout: T.probe }).catch(() => false))) {
      logger.info('[HOTEL FUNNEL] No expanded traveller form — using primary traveller section');
      return;
    }
    await fillB2BTravellerExpandedForm(this.page, data as Parameters<typeof fillB2BTravellerExpandedForm>[1]);
  }

  /** MCP snapshot: PRIMARY TRAVELLER INFORMATION → Mobile Number editable */
  private async fillPrimaryTravellerMobileIfNeeded(): Promise<void> {
    const mobile = this.page.getByRole('textbox', { name: /^Mobile Number$/i }).first();
    if (!(await mobile.isVisible({ timeout: T.probe }).catch(() => false))) {
      return;
    }
    if (await mobile.isDisabled().catch(() => false)) {
      return;
    }
    const current = ((await mobile.inputValue().catch(() => '')) ?? '').trim();
    if (current) {
      return;
    }
    await mobile.fill(FUNNEL_DOM_HOTEL_SANITY.traveller.mobile);
    logger.info('[HOTEL FUNNEL] Filled primary traveller mobile');
  }

  private async fillBookingContactDetails(): Promise<void> {
    const { mobile, email } = FUNNEL_DOM_HOTEL_SANITY.bookingContact;
    const section = this.page.locator('*').filter({ hasText: /booking details will be sent to/i }).first();
    if (!(await section.isVisible({ timeout: T.probe }).catch(() => false))) {
      return;
    }

    const mobileInput = section.getByRole('textbox', { name: /^mobile no/i }).first();
    if (await mobileInput.isVisible({ timeout: T.probe }).catch(() => false)) {
      if (!(await mobileInput.inputValue().catch(() => '')).trim()) {
        await mobileInput.fill(mobile);
      }
    }

    const emailInput = section.getByRole('textbox', { name: /^email$/i }).first();
    if (await emailInput.isVisible({ timeout: T.probe }).catch(() => false)) {
      if (!(await emailInput.inputValue().catch(() => '')).trim()) {
        await emailInput.fill(email);
      }
    }
  }

  private async setPrimaryTravellerIfNeeded(): Promise<void> {
    if (await this.loc.makePrimaryLink.isVisible({ timeout: T.probe }).catch(() => false)) {
      await this.loc.makePrimaryLink.click();
    }
  }

  private async assertTravellerFieldsFilled(): Promise<void> {
    if (!(await hasTravellerValidationErrors(this.page))) {
      return;
    }
    await this.fillTravellerDetails();
    if (await hasTravellerValidationErrors(this.page)) {
      throw new Error('Traveller validation errors remain before ADD TO ITINERARY');
    }
  }

  private isOnQ2TCreateRequest(): boolean {
    return /\/createRequest/.test(this.page.url());
  }

  /**
   * B2B: ADD TO ITINERARY → POST /api/v1/add-to-itinerary → redirect Q2T /createRequest
   * Fallbacks: COMPLETE BOOKING / SEND REQUEST (same reviewCta locator).
   */
  private async clickAddToItineraryAndReturnToQ2T(): Promise<void> {
    if (this.isOnQ2TCreateRequest()) {
      return;
    }

    const cta = this.loc.reviewCta;
    await cta.scrollIntoViewIfNeeded();
    await cta.waitFor({ state: 'visible', timeout: T.page });
    const label = ((await cta.textContent().catch(() => '')) ?? '').trim();

    const addCapture = this.page.waitForResponse(
      (res) => res.url().includes(API_ENDPOINTS.HOTEL_FUNNEL_ADD_TO_ITINERARY),
      { timeout: T.slow }
    );
    const q2tNav = this.page.waitForURL(/\/createRequest/, { timeout: T.slow });

    await cta.click();
    logger.info(`[HOTEL FUNNEL] Clicked review CTA: ${label}`);

    const addRes = await addCapture.catch(() => null);
    if (addRes && addRes.status() >= 400) {
      throw new Error(
        `Hotel add-to-itinerary API failed HTTP ${addRes.status()} after clicking ${label}`
      );
    }

    await q2tNav.catch(() => null);

    if (!this.isOnQ2TCreateRequest()) {
      await this.page.waitForURL(/\/createRequest/, { timeout: T.page }).catch(() => {
        throw new Error(`Not back on Q2T /createRequest after clicking ${label}`);
      });
    }
    logger.info(`[HOTEL FUNNEL] Returned to Q2T: ${this.page.url()}`);
  }

  enableDynamicSessionLogging(): void {
    this.page.on('framenavigated', (frame) => {
      if (frame === this.page.mainFrame()) {
        logger.info(`[HOTEL GUIDE] Navigated → ${frame.url()}`);
      }
    });
    this.page.on('response', (res) => {
      const url = res.url();
      if (url.includes('/funnel/hotels') || url.includes('/requisition/') || url.includes('/api/v1/')) {
        logger.info(`[HOTEL GUIDE API] ${res.request().method()} ${res.status()} ${url.split('?')[0]}`);
      }
    });
  }
}
