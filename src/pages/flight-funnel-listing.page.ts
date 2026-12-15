/**
 * MyBiz Flight Funnel pages (listing → review → add to itinerary)
 * UI is server-driven by B2B-Flights-CBackend; Q2T hosts at /funnel/flights/*
 * Source: B2B-Flights-CBackend sections/listing, search-stream, review-stream, traveller-form
 */

import { Locator, Page } from '@playwright/test';
import { API_ENDPOINTS } from '../config/constants';
import { FUNNEL_INT_SANITY, FUNNEL_INT_PROD } from '../config/funnel-test-data';
import { createB2BFunnelLocators, B2BFunnelLocators } from '../config/funnel-locators';
import {
  fillB2BTravellerExpandedForm,
  fillTravellerFirstLastNameIfShown,
  hasTravellerValidationErrors,
  selectFirstSavedTraveller,
  selectSavedTravellerByNamePattern,
  travellerFormRoot,
} from '../utils/funnel-traveller-form-fill';
import { waitForReadyOrFailPageBreak } from '../utils/funnel-page-break';
import { isProductionEnvironment } from '../utils/prod-submit-guard';
import { runReviewTravellerContractChecks } from '../utils/funnel-review-traveller-contract';
import {
  attachFunnelSessionCapture,
  captureBookingIdDuring,
  checkBookingIdPrefix,
  extractBookingIdFromPlaywrightResponse,
  extractBookingIdFromUrl,
  extractItineraryIdFromUrl,
  fetchBookingIdFromCachePreBook,
  fetchBookingIdFromOrch,
  type FunnelSessionCapture,
} from '../utils/funnel-booking-id';
import logger from '../utils/logger';
import { clickPayCtaAndPeekPaymentPage } from '../utils/personal-payment-peek';
import { T, PAUSE } from '../config/timeouts';

export class FlightFunnelListingPage {
  private readonly loc: B2BFunnelLocators;
  private lastCapturedBookingId: string | null = null;
  private bookingIdSource: string | null = null;
  private funnelSession: FunnelSessionCapture | null = null;

  constructor(private readonly page: Page) {
    this.loc = createB2BFunnelLocators(page);
  }

  /** Start collecting itineraryId + x-gommt headers from funnel traffic (call on review). */
  startFunnelSessionCapture(): void {
    if (this.funnelSession) return;
    this.funnelSession = attachFunnelSessionCapture(this.page);
    const fromUrl = extractItineraryIdFromUrl(this.page.url());
    if (fromUrl) this.funnelSession.itineraryId = fromUrl;
    logger.info(
      `[BOOKING ID] Session capture ON — itineraryId=${this.funnelSession.itineraryId || 'pending'}`
    );
  }

  getLastCapturedBookingId(): string | null {
    return this.lastCapturedBookingId;
  }

  /** Soft-fail: bookingId must start with QT or QM (covers QT9…). */
  checkCapturedBookingIdPrefix(): { passed: boolean; bookingId: string | null; failures: string[] } {
    const result = checkBookingIdPrefix(this.lastCapturedBookingId);
    if (result.passed && this.bookingIdSource) {
      logger.info(`[BOOKING ID PREFIX] source=${this.bookingIdSource}`);
    }
    return result;
  }

  /**
   * Resolve bookingId via orch cache-pre-book-data (BEFORE ADD — review state live).
   * Order: full body (captured keys) → stored template (itId only) → generate-booking-id last.
   */
  async resolveBookingIdViaOrchIfNeeded(): Promise<void> {
    if (this.lastCapturedBookingId) return;

    this.startFunnelSessionCapture();
    const session = this.funnelSession!;
    if (!session.itineraryId) {
      session.itineraryId = extractItineraryIdFromUrl(this.page.url());
    }
    try {
      const u = new URL(this.page.url());
      const cr = u.searchParams.get('crId');
      if (cr) session.crId = cr;
    } catch {
      /* ignore */
    }

    const cachePre = await fetchBookingIdFromCachePreBook(
      this.page.request,
      session,
      session.itineraryId
    );
    if (cachePre.curl) {
      logger.info(`[BOOKING ID] Wrote curl probe (len=${cachePre.curl.length})`);
    }
    if (cachePre.bookingId) {
      this.lastCapturedBookingId = cachePre.bookingId;
      this.bookingIdSource = cachePre.source;
      logger.info(`[BOOKING ID] ${cachePre.detail} → ${cachePre.bookingId}`);
      return;
    }
    logger.warn(`[BOOKING ID] cache-pre-book: ${cachePre.detail}`);

    const orch = await fetchBookingIdFromOrch(this.page.request, session, session.itineraryId);
    if (orch.bookingId) {
      this.lastCapturedBookingId = orch.bookingId;
      this.bookingIdSource = orch.source;
      logger.info(`[BOOKING ID] ${orch.detail} → ${orch.bookingId}`);
      return;
    }
    logger.warn(`[BOOKING ID] ${orch.detail}`);
  }

  /**
   * Wait for listing URL + PROCEED or VIEW FARES, OR fail-fast on page-break.
   */
  async waitForListingPage(timeoutMs = T.slow): Promise<void> {
    await this.page.waitForURL(/\/funnel\/flights\/listing/, { timeout: timeoutMs });
    logger.info(`[FUNNEL LISTING] On listing page: ${this.page.url()}`);
    this.startFunnelSessionCapture();

    await waitForReadyOrFailPageBreak(
      this.page,
      'flights/listing',
      async () => {
        const proceed = await this.loc.listingProceed.isVisible({ timeout: T.probeFast }).catch(() => false);
        const viewFares = await this.loc.listingViewFares
          .first()
          .isVisible({ timeout: T.probeFast })
          .catch(() => false);
        return proceed || viewFares;
      },
      timeoutMs
    );
    logger.info('[FUNNEL LISTING] Flight cards loaded (PROCEED or VIEW FARES visible)');
  }

  /**
   * Official MyBiz INT round-trip: tripType=R, Combined View selected, Individual View disabled.
   * Hard-fail (throws) — not a soft contract.
   */
  async assertMyBizOfficialRoundTripViewSelectionHard(): Promise<void> {
    const url = this.page.url();
    if (!/tripType=R(?:&|$)/i.test(url)) {
      throw new Error(`[INT RT VIEW] Expected tripType=R in listing URL, got: ${url}`);
    }

    await this.loc.flightSelectionViewTitle.waitFor({ state: 'visible', timeout: T.element });

    const combined = await this.resolveFlightSelectionViewOption('Combined View');
    const individual = await this.resolveFlightSelectionViewOption('Individual View');

    const combinedSelected = await this.isFlightSelectionViewOptionSelected(combined);
    if (!combinedSelected) {
      throw new Error('[INT RT VIEW] Combined View must be selected on official MyBiz INT RT listing');
    }

    const individualSelected = await this.isFlightSelectionViewOptionSelected(individual);
    if (individualSelected) {
      throw new Error('[INT RT VIEW] Individual View must not be selected on official MyBiz INT RT listing');
    }

    const individualDisabled = await this.isFlightSelectionViewOptionDisabled(individual);
    if (!individualDisabled) {
      throw new Error('[INT RT VIEW] Individual View must be disabled on official MyBiz INT RT listing');
    }

    logger.info('[INT RT VIEW] PASS — tripType=R, Combined selected, Individual disabled');
  }

  private async resolveFlightSelectionViewOption(label: 'Combined View' | 'Individual View'): Promise<Locator> {
    const fromClass =
      label === 'Combined View' ? this.loc.listingCombinedViewOption : this.loc.listingIndividualViewOption;
    if (await fromClass.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      return fromClass;
    }
    const text = this.page.getByText(new RegExp(`^${label}$`, 'i')).first();
    await text.waitFor({ state: 'visible', timeout: T.element });
    return text.locator(
      'xpath=ancestor::*[contains(@class,"fltSlctView") or contains(@class,"cursorPointer")][1]'
    );
  }

  private async isFlightSelectionViewOptionSelected(option: Locator): Promise<boolean> {
    return option.evaluate((el) => {
      const root = (el.closest('.fltSlctView') as HTMLElement | null) ?? (el as HTMLElement);
      const cls = root.className || '';
      if (/\bselected\b/i.test(cls)) return true;
      const radio = root.querySelector('input[type="radio"]') as HTMLInputElement | null;
      if (radio?.checked) return true;
      return root.getAttribute('aria-checked') === 'true';
    });
  }

  private async isFlightSelectionViewOptionDisabled(option: Locator): Promise<boolean> {
    return option.evaluate((el) => {
      const root = (el.closest('.fltSlctView') as HTMLElement | null) ?? (el as HTMLElement);
      const cls = root.className || '';
      if (/\bdisabled\b/i.test(cls) || /\bdisabledCursor\b/i.test(cls)) return true;
      if (root.getAttribute('aria-disabled') === 'true') return true;
      if (root.querySelector('input[disabled], button[disabled], [aria-disabled="true"]')) return true;
      const pe = getComputedStyle(root).pointerEvents;
      return pe === 'none';
    });
  }

  /**
   * Select first available fare on listing (Q2T requisition flow uses PROCEED, not Book)
   */
  async selectFirstFlight(): Promise<void> {
    // Some cards only show VIEW FARES until expanded
    if (
      !(await this.loc.listingProceed.isVisible({ timeout: T.probe }).catch(() => false)) &&
      (await this.loc.listingViewFares.first().isVisible({ timeout: T.probe }).catch(() => false))
    ) {
      await this.loc.listingViewFares.first().click();
      await this.page.waitForTimeout(PAUSE.medium);
    }
    await this.clickProceedAndWaitForReview(this.loc.listingProceed);
  }

  /**
   * Production IndiGo/6E — Inspector capture:
   *   VIEW FARES on IndiGo card → PROCEED (nth among expanded fares).
   * Prefer under maxPriceInr; else any IndiGo PROCEED; else first fare.
   */
  async selectIndigoFlightUnderMaxPrice(
    maxPriceInr = FUNNEL_INT_PROD.listing.maxPriceInr
  ): Promise<void> {
    const airlineRe = FUNNEL_INT_PROD.listing.airlineNamePattern;

    await this.page
      .getByRole('button', { name: /^(VIEW FARES|PROCEED)$/i })
      .first()
      .waitFor({ state: 'visible', timeout: T.page });

    // 0) Sidebar Airlines → IndiGo / Indigo / 6E when listed (codegen: customCheckbox → VIEW FARES → PROCEED)
    const airlineFilterApplied = await this.tryApplyIndigoAirlinesFilter();
    if (airlineFilterApplied) {
      if (await this.trySelectFirstListingFareAfterFilter(maxPriceInr)) {
        return;
      }
      logger.warn(
        '[FUNNEL LISTING] Airlines filter applied but no selectable fare — scanning cards / fallback'
      );
    }

    // 1) Expand IndiGo rows that hide fares behind VIEW FARES
    const viewFares = this.loc.listingViewFares;
    const vfCount = await viewFares.count();
    logger.info(`[FUNNEL LISTING][PROD] VIEW FARES count=${vfCount} — expand IndiGo rows`);

    for (let i = 0; i < vfCount; i++) {
      const vf = viewFares.nth(i);
      if (!(await vf.isVisible().catch(() => false))) continue;
      const cardText = await this.getAncestorCardText(vf);
      if (!airlineRe.test(cardText)) {
        continue;
      }
      logger.info(
        `[FUNNEL LISTING][PROD] Click VIEW FARES on IndiGo card #${i + 1} (price hint=${this.parseInrPriceFromText(cardText) ?? 'n/a'})`
      );
      await vf.scrollIntoViewIfNeeded().catch(() => null);
      await vf.click();
      await this.page.waitForTimeout(PAUSE.medium);

      if (await this.trySelectIndigoFromAllProceed(airlineRe, maxPriceInr, true)) return;
      if (await this.trySelectIndigoFromAllProceed(airlineRe, maxPriceInr, false)) return;
    }

    // 2) Already-open fares / cards without VIEW FARES
    if (await this.trySelectIndigoFromAllProceed(airlineRe, maxPriceInr, true)) return;
    if (await this.trySelectIndigoFromAllProceed(airlineRe, maxPriceInr, false)) return;

    logger.warn(
      `[FUNNEL LISTING][PROD] No IndiGo/6E PROCEED after VIEW FARES — falling back to first fare`
    );
    await this.selectFirstFlight();
  }

  /**
   * Scan all PROCEED; require IndiGo in ancestor text.
   * When requireUnderMax: skip fares over maxPriceInr.
   */
  private async trySelectIndigoFromAllProceed(
    airlineRe: RegExp,
    maxPriceInr: number,
    requireUnderMax: boolean
  ): Promise<boolean> {
    const proceeds = this.loc.listingAllProceed;
    const count = await proceeds.count();
    logger.info(
      `[FUNNEL LISTING][PROD] Scanning ${count} PROCEED (requireUnderMax=${requireUnderMax}, max=₹${maxPriceInr})`
    );

    for (let i = 0; i < count; i++) {
      const btn = proceeds.nth(i);
      if (!(await btn.isVisible().catch(() => false))) continue;
      const cardText = await this.getAncestorCardText(btn);
      if (!airlineRe.test(cardText)) {
        logger.info(`[FUNNEL LISTING][PROD] Skip PROCEED #${i + 1} — not IndiGo/6E`);
        continue;
      }

      const price = this.parseInrPriceFromText(cardText);
      if (requireUnderMax && (price == null || price > maxPriceInr)) {
        logger.info(
          `[FUNNEL LISTING][PROD] Skip IndiGo PROCEED #${i + 1} — price=${price ?? 'n/a'} (max ${maxPriceInr})`
        );
        continue;
      }

      logger.info(
        `[FUNNEL LISTING][PROD] Selecting IndiGo PROCEED #${i + 1} (~₹${price ?? 'n/a'})`
      );
      await this.clickProceedAndWaitForReview(btn);
      return true;
    }
    return false;
  }

  /**
   * Official DOM OW on lob `/flight/search` (Q2T air revamp — not MyBiz `/funnel/flights`).
   * Codegen: VIEW FARES → SELECT → CONTINUE → review surface.
   * Prefer IndiGo/6E under maxPriceInr.
   */
  async selectOfficialDomOneWayFlight(
    maxPriceInr = FUNNEL_INT_PROD.listing.maxPriceInr
  ): Promise<void> {
    const airlineRe = FUNNEL_INT_PROD.listing.airlineNamePattern;

    await this.page
      .getByRole('button', { name: /^(VIEW FARES|SELECT|PROCEED)$/i })
      .first()
      .waitFor({ state: 'visible', timeout: T.page });

    const fareScan = await this.scanIndigoViewFaresOnListing(airlineRe);

    await this.tryApplyIndigoAirlinesFilter();
    if (await this.trySelectLobViewFaresThenSelect(airlineRe, maxPriceInr, 'under-max-after-filter')) {
      return;
    }

    if (
      await this.trySelectLobViewFaresThenSelect(airlineRe, maxPriceInr, 'under-max-full-scan')
    ) {
      return;
    }

    if (fareScan.cheapestPrice != null && fareScan.cheapestIndex != null) {
      if (fareScan.cheapestPrice > maxPriceInr) {
        logger.warn(
          `[Q2T DOM] No IndiGo/6E ≤ ₹${maxPriceInr} — selecting cheapest IndiGo ₹${fareScan.cheapestPrice} (expand VIEW FARES required)`
        );
      }
      if (
        await this.expandViewFaresAtIndex(fareScan.cheapestIndex) &&
        (await this.clickSelectThenLobReview(airlineRe, Number.POSITIVE_INFINITY))
      ) {
        return;
      }
    }

    if (await this.trySelectAnyLobViewFaresThenSelect()) return;

    throw this.buildQ2tDomListingSelectionError(maxPriceInr, fareScan);
  }

  private async scanIndigoViewFaresOnListing(airlineRe: RegExp): Promise<{
    indigoViewFaresCount: number;
    cheapestPrice: number | null;
    cheapestIndex: number | null;
    cheapestUnderMaxPrice: number | null;
    cheapestUnderMaxIndex: number | null;
    totalViewFares: number;
  }> {
    const viewFares = this.loc.listingViewFares;
    const totalViewFares = await viewFares.count();
    let indigoViewFaresCount = 0;
    let cheapestPrice: number | null = null;
    let cheapestIndex: number | null = null;
    let cheapestUnderMaxPrice: number | null = null;
    let cheapestUnderMaxIndex: number | null = null;
    const maxPriceInr = FUNNEL_INT_PROD.listing.maxPriceInr;

    for (let i = 0; i < totalViewFares; i++) {
      const vf = viewFares.nth(i);
      if (!(await vf.isVisible().catch(() => false))) continue;
      const cardText = await this.getAncestorCardText(vf);
      if (!airlineRe.test(cardText)) continue;
      indigoViewFaresCount += 1;
      const price = this.parseInrPriceFromText(cardText);
      if (price == null) continue;
      if (cheapestPrice == null || price < cheapestPrice) {
        cheapestPrice = price;
        cheapestIndex = i;
      }
      if (price <= maxPriceInr) {
        if (cheapestUnderMaxPrice == null || price < cheapestUnderMaxPrice) {
          cheapestUnderMaxPrice = price;
          cheapestUnderMaxIndex = i;
        }
      }
    }

    return {
      indigoViewFaresCount,
      cheapestPrice,
      cheapestIndex,
      cheapestUnderMaxPrice,
      cheapestUnderMaxIndex,
      totalViewFares,
    };
  }

  private async trySelectLobViewFaresThenSelect(
    airlineRe: RegExp,
    maxPriceInr: number,
    pass: string
  ): Promise<boolean> {
    const viewFares = this.loc.listingViewFares;
    const vfCount = await viewFares.count();
    for (let i = 0; i < vfCount; i++) {
      const vf = viewFares.nth(i);
      if (!(await vf.isVisible().catch(() => false))) continue;
      const cardText = await this.getAncestorCardText(vf);
      if (!airlineRe.test(cardText)) continue;

      const price = this.parseInrPriceFromText(cardText);
      if (price != null && price > maxPriceInr) {
        logger.info(`[Q2T DOM] Skip IndiGo VIEW FARES #${i + 1} ₹${price} > max ₹${maxPriceInr} (${pass})`);
        continue;
      }

      logger.info(`[Q2T DOM] VIEW FARES IndiGo #${i + 1} ₹${price ?? 'n/a'} (${pass})`);
      await vf.scrollIntoViewIfNeeded().catch(() => null);
      await vf.click();
      await this.page.waitForTimeout(PAUSE.medium);

      if (await this.clickSelectThenLobReview(airlineRe, maxPriceInr)) return true;
    }
    return false;
  }

  private async expandViewFaresAtIndex(index: number): Promise<boolean> {
    const vf = this.loc.listingViewFares.nth(index);
    if (!(await vf.isVisible({ timeout: T.probeLong }).catch(() => false))) return false;
    await vf.scrollIntoViewIfNeeded().catch(() => null);
    await vf.click();
    await this.page.waitForTimeout(PAUSE.medium);
    return true;
  }

  private async trySelectAnyLobViewFaresThenSelect(): Promise<boolean> {
    const firstVf = this.loc.listingViewFares.first();
    if (await firstVf.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      logger.warn('[Q2T DOM] Fallback — first visible VIEW FARES (any airline) → SELECT');
      await firstVf.scrollIntoViewIfNeeded().catch(() => null);
      await firstVf.click();
      await this.page.waitForTimeout(PAUSE.medium);
      if (await this.clickSelectThenLobReview(/.*/, Number.POSITIVE_INFINITY)) return true;
    }
    if (await this.clickSelectThenLobReview(/.*/, Number.POSITIVE_INFINITY)) return true;
    return false;
  }

  private buildQ2tDomListingSelectionError(
    maxPriceInr: number,
    scan: {
      indigoViewFaresCount: number;
      cheapestPrice: number | null;
      totalViewFares: number;
      cheapestUnderMaxPrice: number | null;
    }
  ): Error {
    const cheapest =
      scan.cheapestPrice != null ? `₹${scan.cheapestPrice}` : 'not detected (expand VIEW FARES never ran)';
    const underMax =
      scan.cheapestUnderMaxPrice != null
        ? `₹${scan.cheapestUnderMaxPrice}`
        : 'none on listing';
    return new Error(
      `[Q2T DOM] Cannot complete lob flight selection on /flight/search. ` +
        `IndiGo/6E VIEW FARES cards=${scan.indigoViewFaresCount} (total VIEW FARES=${scan.totalViewFares}); ` +
        `cheapest IndiGo=${cheapest}; cheapest ≤ max ₹${maxPriceInr}=${underMax}. ` +
        `SELECT buttons only appear after VIEW FARES — all IndiGo fares were skipped over max or filter did not narrow results. ` +
        `Use Airlines→Indigo sidebar filter, raise FUNNEL_INT_PROD.listing.maxPriceInr, or pick a farther-out date. ` +
        `URL: ${this.page.url()}`
    );
  }

  /** Lob OW: SELECT → optional CONTINUE → wait lob review (not /funnel/flights/review) */
  private async clickSelectThenLobReview(
    airlineRe: RegExp,
    maxPriceInr: number
  ): Promise<boolean> {
    const selects = this.page.getByRole('button', { name: /^SELECT$/i });
    const selectCount = await selects.count();
    for (let i = 0; i < selectCount; i++) {
      const btn = selects.nth(i);
      if (!(await btn.isVisible().catch(() => false))) continue;
      const cardText = await this.getAncestorCardText(btn);
      if (!airlineRe.test(cardText)) continue;
      const price = this.parseInrPriceFromText(cardText);
      if (price != null && price > maxPriceInr) continue;

      logger.info(`[Q2T DOM] Click SELECT #${i + 1} ₹${price ?? 'n/a'}`);
      await btn.scrollIntoViewIfNeeded().catch(() => null);
      await btn.click();
      await this.page.waitForTimeout(PAUSE.medium);

      const cont = this.page.getByRole('button', { name: /^CONTINUE$/i }).first();
      if (await cont.isVisible({ timeout: T.probeLong }).catch(() => false)) {
        await cont.click();
        logger.info('[Q2T DOM] CONTINUE after SELECT');
      }
      await this.waitForPersonalDomReviewPage(T.slow);
      return true;
    }
    return false;
  }

  /**
   * Official DOM OW review on lob (codegen):
   * PROCEED WITHOUT SELECTION → ADD TO ITINERARY → CONTINUE ANYWAY → createRequest.
   * Traveller often already TEST TEST — do NOT click disabled sticky CONTINUE.
   */
  async completeOfficialDomUntilAddToItinerary(): Promise<void> {
    await this.waitForPersonalDomReviewPage(T.slow);

    // Pax picker still open → same path as INT official traveller fill
    const hasPaxList = await this.loc.travellerOptionsList
      .isVisible({ timeout: T.probeLong })
      .catch(() => false);
    if (hasPaxList) {
      await this.completeTravellerAndAddToItinerary();
      return;
    }

    // Enabled CONTINUE only — sticky seats CONTINUE is disabled until a seat is picked
    const continueBtn = this.page.getByRole('button', { name: /^CONTINUE$/i, disabled: false }).first();
    if (await continueBtn.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await continueBtn.scrollIntoViewIfNeeded();
      await continueBtn.click();
      logger.info('[Q2T DOM] CONTINUE (enabled)');
      await this.waitForTravellerContinueToSettle();
      await this.confirmReviewDetailsModal();
    } else {
      logger.info('[Q2T DOM] Skip CONTINUE — missing or disabled (pax already set)');
    }

    await this.skipLobSeatsViaProceedWithoutSelection();

    // ADD opens Review Addons → CONTINUE ANYWAY (handled inside clickAdd…)
    await this.clickAddToItineraryAndReturnToQ2T();
  }

  /**
   * Traveller CONTINUE shows a disabled spinner while lob saves the pax; seats section and
   * PROCEED WITHOUT SELECTION only render after it resolves.
   */
  private async waitForTravellerContinueToSettle(timeoutMs = T.page): Promise<void> {
    const travellerContinue = this.page.getByRole('button', { name: /^CONTINUE$/i }).first();
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const stillVisible = await travellerContinue.isVisible().catch(() => false);
      if (!stillVisible) return;
      if (await travellerContinue.isEnabled().catch(() => false)) return;
      if (await this.loc.proceedWithoutSelection.isVisible().catch(() => false)) return;
      await this.page.waitForTimeout(PAUSE.short);
    }
    throw new Error(
      `[Q2T DOM] Traveller CONTINUE stuck loading for ${timeoutMs / 1000}s — lob review API did not respond (URL: ${this.page.url()})`
    );
  }

  /**
   * Lob `/flightreview` seats map: sticky footer shows disabled CONTINUE +
   * **PROCEED WITHOUT SELECTION** (codegen + error-context). Seat map paints late /
   * below fold — short isVisible misses it; B2B "Skip to Acknowledgement" is absent.
   */
  private async skipLobSeatsViaProceedWithoutSelection(): Promise<void> {
    if (await this.loc.addToItinerary.isVisible({ timeout: T.probe }).catch(() => false)) {
      logger.info('[Q2T DOM] ADD TO ITINERARY already visible — seats step done');
      return;
    }

    await this.loc.lobSeatsMealsSection.scrollIntoViewIfNeeded().catch(() => null);

    const proceed = this.loc.proceedWithoutSelection;
    // Seat map / sticky footer often paints after traveller collapse — wait attached then scroll
    await proceed.waitFor({ state: 'attached', timeout: T.page });
    await proceed.scrollIntoViewIfNeeded().catch(() => null);
    await this.page.waitForTimeout(PAUSE.tiny);
    // Sticky footer can sit under fare summary — force after scroll
    await proceed.click({ force: true, timeout: T.element });
    logger.info('[Q2T DOM] PROCEED WITHOUT SELECTION');
    await this.confirmContinueAnywayModalIfShown(T.probeSlow);
  }

  /** Listing: Airlines filter → IndiGo/6E when available, else first fare (prod enforces max ₹). */
  async selectFlightForCurrentEnv(): Promise<void> {
    const maxPriceInr = isProductionEnvironment(this.page.url())
      ? FUNNEL_INT_PROD.listing.maxPriceInr
      : Number.POSITIVE_INFINITY;
    await this.selectIndigoFlightUnderMaxPrice(maxPriceInr);
  }

  /**
   * Personal DOM RT on lob `/flight/search` (unique vs INT funnel one-way):
   * Prefer IndiGo/6E each leg — same airline rule as official INT, RT shape from codegen:
   *   VIEW FARES (6E card) → SELECT → NEXT FLIGHT → VIEW FARES (6E) → SELECT → CONTINUE
   */
  async selectPersonalDomRoundTripFlights(
    maxPriceInr = FUNNEL_INT_PROD.listing.maxPriceInr
  ): Promise<void> {
    const airlineRe = FUNNEL_INT_PROD.listing.airlineNamePattern;

    await this.page
      .getByRole('button', { name: /^(VIEW FARES|SELECT|PROCEED)$/i })
      .first()
      .waitFor({ state: 'visible', timeout: T.page });

    await this.applyIndigoAirlineFilterIfPresent();

    await this.selectIndigoLegPersonalDom(airlineRe, maxPriceInr, 'outbound');

    const nextFlight = this.loc.listingNextFlight;
    if (await nextFlight.isVisible({ timeout: T.probeSlow }).catch(() => false)) {
      await nextFlight.click();
      logger.info('[PERSONAL DOM] NEXT FLIGHT → return leg');
      await this.page
        .getByRole('button', { name: /^(VIEW FARES|SELECT|PROCEED)$/i })
        .first()
        .waitFor({ state: 'visible', timeout: T.page });
      await this.applyIndigoAirlineFilterIfPresent();
      await this.selectIndigoLegPersonalDom(airlineRe, maxPriceInr, 'return');
    } else {
      // Tab UI: Bangalore → Kolkata
      const returnTab = this.page
        .getByText(/Bangalore\s*→\s*Kolkata|Bengaluru\s*→\s*Kolkata/i)
        .first();
      if (await returnTab.isVisible({ timeout: T.probeLong }).catch(() => false)) {
        await returnTab.click();
        logger.info('[PERSONAL DOM] Clicked return tab');
        await this.page.waitForTimeout(PAUSE.medium);
        await this.applyIndigoAirlineFilterIfPresent();
        await this.selectIndigoLegPersonalDom(airlineRe, maxPriceInr, 'return');
      } else {
        throw new Error('[PERSONAL DOM] NEXT FLIGHT / return tab not found — cannot complete RT');
      }
    }

    const continueBtn = this.loc.listingContinue;
    await continueBtn.waitFor({ state: 'visible', timeout: T.page });
    this.startFunnelSessionCapture();
    await continueBtn.click();
    logger.info('[PERSONAL DOM] CONTINUE after both legs');

    // Review may be funnel URL or lob review / same SPA with traveller CTA
    await this.page
      .waitForURL(/\/funnel\/flights\/review|\/flight\/|review|traveller/i, { timeout: T.slow })
      .catch(() => null);
    await this.page
      .getByRole('button', { name: /^(CONTINUE|TEST TEST|COMPLETE BOOKING)$/i })
      .first()
      .waitFor({ state: 'visible', timeout: T.slow });
    logger.info(`[PERSONAL DOM] Post-CONTINUE URL=${this.page.url().slice(0, 160)}`);
  }

  /**
   * Scroll to Airlines filters; tick IndiGo / Indigo / 6E if present.
   * Returns true when filter interaction ran (list may still be empty).
   */
  private async tryApplyIndigoAirlinesFilter(): Promise<boolean> {
    const airlinesSection = this.page
      .locator('div, section, h3, h4, p, span')
      .filter({ hasText: /^Airlines$/i })
      .first();
    await airlinesSection.scrollIntoViewIfNeeded().catch(() => null);
    await this.page.waitForTimeout(PAUSE.short);

    // Lob `/flight/search` — Airlines list items (6E logo + "Indigo"), not always checkboxes
    const lobIndigoItem = this.page
      .getByRole('listitem')
      .filter({ hasText: /^Indigo$/i })
      .first();
    if (await lobIndigoItem.isVisible({ timeout: T.probe }).catch(() => false)) {
      await lobIndigoItem.scrollIntoViewIfNeeded().catch(() => null);
      await lobIndigoItem.click();
      logger.info('[FUNNEL LISTING] Airlines filter: lob listitem Indigo/6E');
      await this.waitForListingCardsAfterFilter();
      return true;
    }

    const optionLabels = [/^\s*IndiGo\s*$/i, /^\s*Indigo\s*$/i, /^\s*6E\s*$/i, /\bIndiGo\b/i];
    for (const labelRe of optionLabels) {
      const optionRow = this.page
        .locator('li, label, div.cursorPointer, div.makeFlex')
        .filter({ hasText: labelRe })
        .filter({ hasNot: this.page.getByRole('button', { name: /^PROCEED$/i }) })
        .first();

      if (!(await optionRow.isVisible({ timeout: T.probe }).catch(() => false))) {
        continue;
      }

      await optionRow.scrollIntoViewIfNeeded().catch(() => null);

      const input = optionRow.locator('input[type="checkbox"]').first();
      if (await input.count()) {
        const checked = await input.isChecked().catch(() => false);
        if (!checked) {
          const square = optionRow.locator('.customCheckbox b, .customCheckbox, b').first();
          if (await square.isVisible({ timeout: T.probeFast }).catch(() => false)) {
            await square.click({ force: true });
          } else {
            await input.check({ force: true }).catch(async () => optionRow.click());
          }
          logger.info(`[FUNNEL LISTING] Airlines filter checked (${labelRe})`);
          await this.waitForListingCardsAfterFilter();
          return true;
        }
        logger.info('[FUNNEL LISTING] Airlines filter already checked (IndiGo/6E)');
        return true;
      }

      const squareOnly = optionRow.locator('.customCheckbox b, .customCheckbox').first();
      if (await squareOnly.isVisible({ timeout: T.probeFast }).catch(() => false)) {
        await squareOnly.click({ force: true });
        logger.info(`[FUNNEL LISTING] Airlines filter via customCheckbox (${labelRe})`);
        await this.waitForListingCardsAfterFilter();
        return true;
      }

      await optionRow.click();
      logger.info(`[FUNNEL LISTING] Airlines filter row click (${labelRe})`);
      await this.waitForListingCardsAfterFilter();
      return true;
    }

    logger.info('[FUNNEL LISTING] No IndiGo/6E Airlines filter on sidebar — skip filter');
    return false;
  }

  private async waitForListingCardsAfterFilter(): Promise<void> {
    await this.page.waitForTimeout(PAUSE.long);
    await this.page
      .getByRole('button', { name: /^(VIEW FARES|SELECT|PROCEED)$/i })
      .first()
      .waitFor({ state: 'visible', timeout: T.page })
      .catch(() => null);
  }

  /** After Airlines filter: first card VIEW FARES → PROCEED (codegen often PROCEED.nth(1)). */
  private async trySelectFirstListingFareAfterFilter(maxPriceInr: number): Promise<boolean> {
    const firstViewFares = this.loc.listingViewFares.first();
    if (await firstViewFares.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      const cardText = await this.getAncestorCardText(firstViewFares);
      const price = this.parseInrPriceFromText(cardText);
      if (price != null && price > maxPriceInr) {
        logger.info(`[FUNNEL LISTING] Filtered first fare ₹${price} > max ₹${maxPriceInr}`);
        return false;
      }
      await firstViewFares.scrollIntoViewIfNeeded().catch(() => null);
      await firstViewFares.click();
      await this.page.waitForTimeout(PAUSE.medium);
    }

    const proceeds = this.loc.listingAllProceed;
    const count = await proceeds.count();
    for (const idx of [1, 0]) {
      if (idx >= count) continue;
      const btn = proceeds.nth(idx);
      if (!(await btn.isVisible({ timeout: T.probe }).catch(() => false))) continue;
      const cardText = await this.getAncestorCardText(btn);
      const price = this.parseInrPriceFromText(cardText);
      if (price != null && price > maxPriceInr) continue;
      logger.info(`[FUNNEL LISTING] PROCEED after filter #${idx + 1} (~₹${price ?? 'n/a'})`);
      await btn.scrollIntoViewIfNeeded().catch(() => null);
      await this.clickProceedAndWaitForReview(btn);
      return true;
    }

    if (await this.loc.listingProceed.isVisible({ timeout: T.probe }).catch(() => false)) {
      await this.clickProceedAndWaitForReview(this.loc.listingProceed);
      return true;
    }
    return false;
  }

  /** Personal DOM lob — same Airlines filter helper */
  private async applyIndigoAirlineFilterIfPresent(): Promise<void> {
    await this.tryApplyIndigoAirlinesFilter();
  }

  /**
   * One RT leg: find IndiGo/6E card → VIEW FARES → SELECT (codegen often SELECT.nth(1)).
   * Same IndiGo rule as INT; CTA is SELECT not PROCEED on lob search.
   */
  private async selectIndigoLegPersonalDom(
    airlineRe: RegExp,
    maxPriceInr: number,
    leg: string
  ): Promise<void> {
    // Prefer card scoped: has Indigo/6E + VIEW FARES
    const indigoViewFares = this.page
      .locator('div, li, article, section')
      .filter({ hasText: airlineRe })
      .filter({ has: this.page.getByRole('button', { name: /^VIEW FARES$/i }) })
      .getByRole('button', { name: /^VIEW FARES$/i })
      .first();

    if (await indigoViewFares.isVisible({ timeout: T.probeSlow }).catch(() => false)) {
      const cardText = await this.getAncestorCardText(indigoViewFares);
      const price = this.parseInrPriceFromText(cardText);
      logger.info(
        `[PERSONAL DOM][${leg}] VIEW FARES on IndiGo/6E (₹${price ?? 'n/a'})`
      );
      await indigoViewFares.scrollIntoViewIfNeeded().catch(() => null);
      await indigoViewFares.click();
      await this.page.waitForTimeout(PAUSE.medium);
    } else {
      // Walk VIEW FARES buttons and pick IndiGo ancestor (same as INT prod)
      const viewFares = this.loc.listingViewFares;
      const vfCount = await viewFares.count();
      let clicked = false;
      for (let i = 0; i < vfCount; i++) {
        const vf = viewFares.nth(i);
        if (!(await vf.isVisible().catch(() => false))) continue;
        const cardText = await this.getAncestorCardText(vf);
        if (!airlineRe.test(cardText)) continue;
        const price = this.parseInrPriceFromText(cardText);
        if (price != null && price > maxPriceInr) {
          logger.info(`[PERSONAL DOM][${leg}] Skip IndiGo VIEW FARES #${i + 1} ₹${price} > max`);
          continue;
        }
        logger.info(`[PERSONAL DOM][${leg}] VIEW FARES IndiGo #${i + 1} ₹${price ?? 'n/a'}`);
        await vf.scrollIntoViewIfNeeded().catch(() => null);
        await vf.click();
        await this.page.waitForTimeout(PAUSE.medium);
        clicked = true;
        break;
      }
      if (!clicked) {
        throw new Error(`[PERSONAL DOM][${leg}] No IndiGo/6E VIEW FARES found`);
      }
    }

    // Codegen: SELECT.nth(1) after expand — first SELECT can be sticky/other
    const selects = this.page.getByRole('button', { name: /^SELECT$/i });
    await selects.first().waitFor({ state: 'visible', timeout: T.element });
    const selectCount = await selects.count();
    const selectIdx = selectCount > 1 ? 1 : 0;
    await selects.nth(selectIdx).click();
    logger.info(`[PERSONAL DOM][${leg}] SELECT nth(${selectIdx}) of ${selectCount}`);
    await this.page.waitForTimeout(PAUSE.medium);
  }

  /** Wait for lob or funnel listing cards (VIEW FARES) — not funnel-URL-only */
  async waitForPersonalDomListingPage(timeoutMs = T.slow): Promise<void> {
    await this.page.waitForURL(/\/flight\/search|\/funnel\/flights\/listing/i, {
      timeout: timeoutMs,
    });
    this.startFunnelSessionCapture();
    await this.page
      .getByRole('button', { name: /^(VIEW FARES|SELECT|PROCEED)$/i })
      .first()
      .waitFor({ state: 'visible', timeout: timeoutMs });
    logger.info(`[PERSONAL DOM] Listing ready: ${this.page.url().slice(0, 160)}`);
  }

  /**
   * Review after listing CONTINUE — funnel or lob traveller surface.
   * Listing also shows a CONTINUE bar and "1 Traveller, Economy"; match review-only elements.
   */
  async waitForPersonalDomReviewPage(timeoutMs = T.slow): Promise<void> {
    await this.loc.completeBookingHeading
      .or(this.page.getByRole('button', { name: /^(TRAVELLER DETAILS|TEST TEST|COMPLETE BOOKING)$/i }))
      .or(this.page.getByText(/secure my trip/i))
      .first()
      .waitFor({ state: 'visible', timeout: timeoutMs });
    this.startFunnelSessionCapture();
    logger.info(`[PERSONAL DOM] Review/traveller ready: ${this.page.url().slice(0, 160)}`);
  }

  /**
   * Personal DOM RT review — **single adult only** (no multipax).
   * Select TEST TEST → CONTINUE → seats skip → COMPLETE BOOKING →
   * payment page peek (~2s) → close (do not pay).
   */
  async completePersonalDomUntilCompleteBookingReady(options?: {
    firstName?: string;
    lastName?: string;
    travellerButtonName?: string;
    travellerLabelPattern?: RegExp;
  }): Promise<void> {
    const firstName = options?.firstName ?? FUNNEL_INT_PROD.traveller.firstName;
    const lastName = options?.lastName ?? FUNNEL_INT_PROD.traveller.lastName;
    const buttonName = options?.travellerButtonName ?? 'TEST TEST';
    const labelPattern = options?.travellerLabelPattern ?? FUNNEL_INT_PROD.traveller.paxLabelPattern;

    // Codegen: optional travel insurance radio before pax
    const insureYes = this.page.getByRole('radio', { name: /Yes,?\s*secure my trip/i }).first();
    if (await insureYes.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await insureYes.check().catch(async () => {
        await insureYes.click();
      });
      logger.info('[PERSONAL DOM] Selected travel insurance: Yes, secure my trip');
    }

    await this.selectSinglePersonalDomTraveller(buttonName, labelPattern);
    await fillTravellerFirstLastNameIfShown(this.page, firstName, lastName);
    await this.fillExpandedTravellerDetails();
    await this.fillBookingContactDetails();
    await this.setPrimaryTravellerIfNeeded();

    await this.ensureTravellerAddedBeforeContinue();
    const continueBtn = this.loc.reviewContinue;
    await continueBtn.scrollIntoViewIfNeeded();
    await continueBtn.waitFor({ state: 'visible', timeout: T.page });
    await continueBtn.click();
    logger.info('[FUNNEL REVIEW][PERSONAL DOM] CONTINUE (traveller)');
    await this.confirmReviewDetailsModal();

    await this.skipLobSeatsViaProceedWithoutSelection().catch(async () => {
      logger.warn('[PERSONAL DOM] PROCEED WITHOUT SELECTION miss — B2B-style seats skip');
      await this.completeSeatsAndMealsForPersonalPay();
      await this.confirmContinueAnywayModalIfShown();
    });

    const completeBooking = this.loc.completeBooking;
    await completeBooking.waitFor({ state: 'visible', timeout: T.page });
    await clickPayCtaAndPeekPaymentPage(this.page, completeBooking, 'COMPLETE BOOKING');
    logger.info('[FUNNEL REVIEW][PERSONAL DOM] Payment peeked + closed — done');
  }

  /**
   * Lob review: pax rows are buttons; real control is
   * `<input id="adt0" class="invisible">` (Playwright check() fails visibility).
   * Must click label / visible square / JS-click input — not the name expand alone.
   */
  private async selectSinglePersonalDomTraveller(
    buttonName: string,
    labelPattern: RegExp
  ): Promise<void> {
    await this.scrollToPersonalDomTravellerSection();

    if (await this.checkPersonalDomPassengerCheckbox(buttonName, labelPattern)) {
      await this.assertPersonalDomTravellerSelected();
      return;
    }

    // Fallback: first adult invisible checkbox (#adt0)
    if (await this.checkInvisibleAdultCheckbox(0)) {
      await this.assertPersonalDomTravellerSelected();
      return;
    }

    const matched = await selectSavedTravellerByNamePattern(
      this.page,
      this.loc.travellerPaxSelectorLabel,
      this.loc.travellerOptionsList,
      labelPattern
    );
    if (matched) {
      await this.assertPersonalDomTravellerSelected();
      return;
    }

    throw new Error(
      '[PERSONAL DOM] Could not select passenger checkbox (still 0/1) — CONTINUE disabled'
    );
  }

  /** Prefer TEST TEST row → invisible #adtN / label[for] / custom square / left-edge click */
  private async checkPersonalDomPassengerCheckbox(
    buttonName: string,
    labelPattern: RegExp
  ): Promise<boolean> {
    const nameRe = new RegExp(
      `^${buttonName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`,
      'i'
    );

    // Row / button for named pax (a11y: button "TEST TEST")
    const paxBtn = this.page.getByRole('button', { name: nameRe }).first();
    const row = this.page
      .locator('li, label, div')
      .filter({ has: this.page.locator(`input[type="checkbox"][id^="adt"], input.invisible[type="checkbox"]`) })
      .filter({ hasText: nameRe })
      .first()
      .or(
        this.page
          .locator('li, label, div')
          .filter({ has: paxBtn })
          .filter({ hasNotText: /Wheel chair|Gender|Mobile Number/i })
          .first()
      );

    if (await row.count().then((c) => c > 0).catch(() => false)) {
      if (await this.toggleInvisiblePaxCheckbox(row, buttonName)) return true;
    }

    if (await paxBtn.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      // Parent of button often holds the invisible input
      const parent = paxBtn.locator('xpath=ancestor::*[.//input[@type="checkbox"]][1]');
      if (await parent.count()) {
        if (await this.toggleInvisiblePaxCheckbox(parent, buttonName)) return true;
      }
      // Last resort: click left ~18px of button (visual checkbox square)
      const box = await paxBtn.boundingBox();
      if (box) {
        await this.page.mouse.click(box.x + 10, box.y + box.height / 2);
        logger.info(`[PERSONAL DOM] Clicked left edge of button: ${buttonName}`);
        if (await this.isPersonalDomTravellerCounterSelected()) return true;
      }
    }

    // Pattern row (Test Test)
    const rowPat = this.page
      .locator('li, label, div')
      .filter({ has: this.page.locator('input[type="checkbox"]') })
      .filter({ hasText: labelPattern })
      .first();
    if (await rowPat.count()) {
      if (await this.toggleInvisiblePaxCheckbox(rowPat, 'pattern')) return true;
    }

    return false;
  }

  /** #adt0 / #adt1 — lob adult checkboxes (class=invisible) */
  private async checkInvisibleAdultCheckbox(index: number): Promise<boolean> {
    const input = this.page.locator(`#adt${index}, input[name="adt${index}"]`).first();
    if (!(await input.count())) return false;
    return this.activateInvisibleCheckbox(input, `#adt${index}`);
  }

  /**
   * Invisible checkbox (class=invisible): do NOT use locator.check() — fails visibility.
   * Prefer label[for], custom square, then DOM click/change.
   */
  private async toggleInvisiblePaxCheckbox(row: Locator, label: string): Promise<boolean> {
    await row.scrollIntoViewIfNeeded().catch(() => null);

    const input = row.locator('input[type="checkbox"]').first();
    if (!(await input.count())) return false;
    return this.activateInvisibleCheckbox(input, label);
  }

  private async activateInvisibleCheckbox(input: Locator, label: string): Promise<boolean> {
    const already = await input.isChecked().catch(() => false);
    if (already) {
      logger.info(`[PERSONAL DOM] Checkbox already checked: ${label}`);
      return true;
    }

    const id = ((await input.getAttribute('id')) ?? '').trim();

    // 1) Visible label[for=adt0]
    if (id) {
      const forLabel = this.page.locator(`label[for="${id}"]`).first();
      if (await forLabel.isVisible({ timeout: T.probe }).catch(() => false)) {
        await forLabel.click();
        logger.info(`[PERSONAL DOM] Clicked label[for=${id}]`);
        if (await input.isChecked().catch(() => false)) return true;
      }
    }

    // 2) Parent label / .customCheckbox / square <b>
    const wrap = input.locator(
      'xpath=ancestor::label[1] | xpath=ancestor::*[contains(@class,"checkbox") or contains(@class,"Checkbox")][1]'
    );
    if (await wrap.count()) {
      const square = wrap.locator('b, span.customCheckbox, .customCheckbox').first();
      if (await square.isVisible({ timeout: T.probeFast }).catch(() => false)) {
        await square.click({ force: true });
        logger.info(`[PERSONAL DOM] Clicked custom checkbox square: ${label}`);
        if (await input.isChecked().catch(() => false)) return true;
      }
      if (await wrap.first().isVisible({ timeout: T.probeFast }).catch(() => false)) {
        await wrap.first().click({ force: true });
        logger.info(`[PERSONAL DOM] Clicked checkbox wrapper: ${label}`);
        if (await input.isChecked().catch(() => false)) return true;
      }
    }

    // 3) Native DOM click (bypasses Playwright visibility on class=invisible)
    await input.evaluate(
      (el: {
        checked: boolean;
        click: () => void;
        dispatchEvent: (e: unknown) => void;
      }) => {
        el.click();
        if (!el.checked) {
          el.checked = true;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    );
    logger.info(`[PERSONAL DOM] DOM-activated invisible checkbox: ${label}`);
    return true;
  }

  private async isPersonalDomTravellerCounterSelected(): Promise<boolean> {
    const zero = await this.page.getByText(/\b0\s*\/\s*\d+\b/).first().isVisible().catch(() => false);
    if (zero) return false;
    const selected = await this.page
      .getByText(/\b[1-9]\d*\s*\/\s*\d+\b/)
      .first()
      .isVisible()
      .catch(() => false);
    if (selected) return true;
    return this.loc.reviewContinue.isEnabled().catch(() => false);
  }

  /** Hard fail if still 0/1 — CONTINUE would stay disabled */
  private async assertPersonalDomTravellerSelected(): Promise<void> {
    for (let i = 0; i < 25; i++) {
      if (await this.isPersonalDomTravellerCounterSelected()) {
        const txt =
          ((await this.page.getByText(/\b[1-9]\d*\s*\/\s*\d+\b/).first().textContent().catch(() => '')) ??
            '') || 'CONTINUE enabled';
        logger.info(`[PERSONAL DOM] Traveller selected: ${String(txt).trim()}`);
        return;
      }
      await this.page.waitForTimeout(PAUSE.tiny);
    }
    throw new Error('[PERSONAL DOM] Traveller still 0/1 after checkbox activate — CONTINUE disabled');
  }

  /** Scroll past FLIGHT SUMMARY / cancellation policy into traveller picker */
  private async scrollToPersonalDomTravellerSection(): Promise<void> {
    const heading = this.page
      .getByText(/TRAVELLER DETAILS|Traveller Details|ADD TRAVELLER|Select Traveller/i)
      .first();

    // Breadcrumb / tab "TRAVELLER DETAILS" on Complete Your Booking
    if (await heading.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await heading.click().catch(() => null);
      await heading.scrollIntoViewIfNeeded().catch(() => null);
    }

    // Progressive scroll — summary + policy sit above the fold
    for (let i = 0; i < 8; i++) {
      const preferred = this.page.getByRole('button', { name: /TEST TEST|Test Test/i }).first();
      const paxLabel = this.loc.travellerPaxSelectorLabel.first();
      if (
        (await preferred.isVisible({ timeout: T.probeFast }).catch(() => false)) ||
        (await paxLabel.isVisible({ timeout: T.probeFast }).catch(() => false))
      ) {
        break;
      }
      await this.page.mouse.wheel(0, 600);
      await this.page.waitForTimeout(PAUSE.tiny);
    }

    await this.page
      .getByText(/TRAVELLER DETAILS|Traveller Details/i)
      .first()
      .scrollIntoViewIfNeeded()
      .catch(() => null);

    logger.info('[PERSONAL DOM] Scrolled toward traveller / passenger list');
  }

  /** TC: Modify Search visible + enabled on MyBiz INT listing sticky bar */
  async assertModifySearchVisibleAndEnabled(): Promise<void> {
    const btn = this.loc.listingModifySearch;
    await btn.waitFor({ state: 'visible', timeout: T.element });
    const enabled = await btn.isEnabled().catch(() => false);
    if (!enabled) {
      throw new Error('[FUNNEL LISTING] Modify Search is visible but not enabled');
    }
    logger.info('[FUNNEL LISTING] Modify Search visible + enabled');
  }

  /**
   * TC: BOOKING FOR is display-only / non-editable on listing (MyBiz INT).
   * Fails the calling test when editable controls are found.
   */
  async assertBookingForDisabled(): Promise<void> {
    await this.loc.listingBookingForLabel.waitFor({ state: 'visible', timeout: T.element });
    const field = this.loc.listingBookingForField;
    const editable = await this.isListingHeaderFieldEditable(field, 'BOOKING FOR');
    if (editable) {
      throw new Error(
        '[FUNNEL LISTING] BOOKING FOR should be disabled/non-editable on listing but looks interactive'
      );
    }
    logger.info('[FUNNEL LISTING] BOOKING FOR is disabled / non-editable');
  }

  /**
   * TC: PASSENGERS & CLASS is display-only / non-editable on listing (MyBiz INT).
   */
  async assertPassengersAndClassDisabled(): Promise<void> {
    await this.loc.listingPassengersClassLabel.waitFor({ state: 'visible', timeout: T.element });
    const field = this.loc.listingPassengersClassField;
    const editable = await this.isListingHeaderFieldEditable(field, 'PASSENGERS & CLASS');
    if (editable) {
      throw new Error(
        '[FUNNEL LISTING] PASSENGERS & CLASS should be disabled/non-editable on listing but looks interactive'
      );
    }
    logger.info('[FUNNEL LISTING] PASSENGERS & CLASS is disabled / non-editable');
  }

  /**
   * Run all 3 INT listing sticky-bar contract checks without aborting the caller.
   * Returns failure messages (empty = all passed). Used as soft-fail inside INT Sanity.
   */
  async checkListingContract(): Promise<{ passed: boolean; failures: string[] }> {
    const checks: Array<{ id: string; name: string; run: () => Promise<void> }> = [
      {
        id: 'TC_FUNNEL_INT_LISTING_001',
        name: 'Modify Search visible + enabled',
        run: () => this.assertModifySearchVisibleAndEnabled(),
      },
      {
        id: 'TC_FUNNEL_INT_LISTING_002',
        name: 'BOOKING FOR disabled / non-editable',
        run: () => this.assertBookingForDisabled(),
      },
      {
        id: 'TC_FUNNEL_INT_LISTING_003',
        name: 'PASSENGERS & CLASS disabled / non-editable',
        run: () => this.assertPassengersAndClassDisabled(),
      },
    ];

    const failures: string[] = [];
    for (const check of checks) {
      try {
        await check.run();
        logger.info(`[LISTING CONTRACT] PASS: ${check.id} — ${check.name}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const line = `${check.id}: ${check.name} — ${msg}`;
        failures.push(line);
        logger.warn(`[LISTING CONTRACT] SOFT FAIL: ${line}`);
      }
    }

    return { passed: failures.length === 0, failures };
  }

  /** Expand saved pax form so review contract / fill can run. Idempotent. */
  async ensureTravellerFormExpanded(): Promise<void> {
    await this.addAdultTravellerIfNeeded();
    await travellerFormRoot(this.page).waitFor({ state: 'visible', timeout: T.element });
  }

  /**
   * Soft-fail review contract: prefilled traveller/GST fields locked;
   * Booking details Country Code / Mobile / Email editable.
   */
  async checkReviewTravellerContract(): Promise<{ passed: boolean; failures: string[] }> {
    return runReviewTravellerContractChecks(this.page);
  }

  /**
   * Editable = enabled button/combobox/listbox/select inside field, OR aria-disabled=false
   * on an interactive control, OR cursor pointer on a clickable wrapper with role.
   */
  private async isListingHeaderFieldEditable(field: Locator, label: string): Promise<boolean> {
    const interactive = field
      .locator(
        [
          'button:not([disabled]):not([aria-disabled="true"])',
          'select:not([disabled])',
          '[role="combobox"]:not([aria-disabled="true"])',
          '[role="listbox"]:not([aria-disabled="true"])',
          'input:not([disabled]):not([readonly])',
          'a[href]',
        ].join(', ')
      )
      .first();

    if (await interactive.isVisible({ timeout: T.probe }).catch(() => false)) {
      logger.warn(`[FUNNEL LISTING] ${label}: found interactive control — treating as editable`);
      return true;
    }

    // Whole field marked disabled → non-editable
    const attrs = await field
      .evaluate((el) => {
        const node = el as {
          getAttribute: (n: string) => string | null;
          className?: string;
        };
        return {
          ariaDisabled: node.getAttribute('aria-disabled'),
          disabled: node.getAttribute('disabled'),
          className: String(node.className || ''),
        };
      })
      .catch(() => null);

    if (
      attrs &&
      (attrs.ariaDisabled === 'true' ||
        attrs.disabled != null ||
        /disabled|readonly|no-?pointer|locked/i.test(attrs.className))
    ) {
      return false;
    }

    // Label present + value text only, no interactive children → treat as disabled display
    logger.info(`[FUNNEL LISTING] ${label}: no interactive controls — treating as disabled`);
    return false;
  }

  private async getAncestorCardText(btn: Locator): Promise<string> {
    return btn
      .evaluate((el: { parentElement: unknown; innerText?: string }) => {
        let n: { parentElement: unknown; innerText?: string } | null = el;
        let best = el.innerText || '';
        for (let d = 0; d < 12 && n; d++) {
          n = n.parentElement as typeof n;
          const text = n?.innerText ?? '';
          if (text.length > 40 && text.length < 4000 && text.length > best.length) {
            best = text;
          }
        }
        return best;
      })
      .catch(() => '');
  }

  private parseInrPriceFromText(text: string): number | null {
    const cleaned = text.replace(/\u00a0/g, ' ');
    const matches = [
      ...cleaned.matchAll(/(?:₹|Rs\.?)\s*([\d,]+)/gi),
      ...cleaned.matchAll(/\b([\d]{1,2},[\d]{3})\b/g),
    ];
    const values = matches
      .map((m) => Number(String(m[1]).replace(/,/g, '')))
      .filter((n) => Number.isFinite(n) && n >= 500 && n <= 500_000);
    if (values.length === 0) return null;
    return Math.min(...values);
  }

  private async clickProceedAndWaitForReview(proceedBtn: Locator): Promise<void> {
    this.startFunnelSessionCapture();
    const selectComboCapture = this.page
      .waitForResponse(
        (res) =>
          res.url().includes(API_ENDPOINTS.FUNNEL_SELECT_COMBO) && res.status() === 200,
        { timeout: T.slow }
      )
      .catch(() => null);

    const reviewNav = this.page.waitForURL(/\/funnel\/flights\/review/, { timeout: T.slow });

    await proceedBtn.click();
    logger.info('[FUNNEL LISTING] Clicked PROCEED on flight fare');

    const selectRes = await Promise.race([selectComboCapture, reviewNav.then(() => null)]);
    if (selectRes && this.funnelSession) {
      try {
        const text = await selectRes.text();
        const fltM = text.match(
          /"(?:fltLookUpKey|flightLookUpKey|flightLookupKey)"\s*:\s*"([^"\\]+)"/i
        );
        const jrnyM = text.match(/"(?:jrnyKey|journeyKey)"\s*:\s*"([^"\\]+)"/i);
        if (fltM?.[1]) {
          this.funnelSession.fltLookUpKey = fltM[1];
          logger.info(`[BOOKING ID] select-combo fltLookUpKey=${fltM[1].slice(0, 80)}`);
        }
        if (jrnyM?.[1]) {
          this.funnelSession.jrnyKey = jrnyM[1];
          logger.info(`[BOOKING ID] select-combo jrnyKey=${jrnyM[1].slice(0, 80)}`);
        }
        if (!this.funnelSession.fltLookUpKey && this.funnelSession.jrnyKey) {
          const { deriveFltLookUpFromJrnyKey } = await import('../utils/funnel-booking-id');
          const derived = deriveFltLookUpFromJrnyKey(this.funnelSession.jrnyKey);
          if (derived) {
            this.funnelSession.fltLookUpKey = derived;
            logger.info(`[BOOKING ID] Derived fltLookUpKey from select-combo jrnyKey → ${derived}`);
          }
        }
        logger.info(
          `[BOOKING ID] select-combo body snippet: ${text.slice(0, 200).replace(/\s+/g, ' ')}`
        );
      } catch (e) {
        logger.warn(`[BOOKING ID] select-combo body read failed: ${e}`);
      }
    }
    await reviewNav;
    logger.info(`[FUNNEL LISTING] Navigated to review: ${this.page.url()}`);
  }

  /**
   * Wait for review page — fail-fast if "Page cannot be loaded" (CB/UI break).
   */
  async waitForReviewPage(timeoutMs = T.slow): Promise<void> {
    await this.page.waitForURL(/\/funnel\/flights\/review/, { timeout: timeoutMs });
    this.startFunnelSessionCapture();
    const it = extractItineraryIdFromUrl(this.page.url());
    if (it && this.funnelSession) {
      this.funnelSession.itineraryId = it;
      logger.info(`[BOOKING ID] itineraryId from review URL: ${it}`);
    }

    await waitForReadyOrFailPageBreak(
      this.page,
      'flights/review',
      async () => {
        const continueBtn = this.loc.reviewContinue;
        return (
          (await continueBtn.isVisible({ timeout: T.probeFast }).catch(() => false)) ||
          (await this.loc.addToItinerary.isVisible({ timeout: T.probeFast }).catch(() => false)) ||
          (await this.loc.completeBookingHeading.isVisible({ timeout: T.probeFast }).catch(() => false))
        );
      },
      timeoutMs
    );
    const continueBtn = this.loc.reviewContinue;
    await continueBtn.scrollIntoViewIfNeeded().catch(() => null);
    logger.info('[FUNNEL REVIEW] Review page ready');
  }

  /**
   * Guide mode: pause on review page — user drives Seats/Meals → ADD TO ITINERARY.
   * Navigation + funnel API calls are logged to terminal while you click (I read the log file).
   */
  async pauseForManualGuideAtReview(): Promise<void> {
    const heading = this.loc.completeBookingHeading;
    await heading.waitFor({ state: 'visible', timeout: T.page }).catch(() => null);

    this.attachGuideSessionListeners();

    logger.info('='.repeat(60));
    logger.info('[FUNNEL GUIDE] Review page ready — automation stops here');
    logger.info(`[FUNNEL GUIDE] URL: ${this.page.url()}`);
    logger.info('[FUNNEL GUIDE] B2B review flow (server-driven):');
    logger.info('[FUNNEL GUIDE]   1. Flights Summary');
    logger.info('[FUNNEL GUIDE]   2. Travel Insurance');
    logger.info('[FUNNEL GUIDE]   3. Traveller Detail → CONTINUE → Review Details CONFIRM');
    logger.info('[FUNNEL GUIDE]   4. Seats and Meals → pick seat OR Skip to Acknowledgement / CONTINUE');
    logger.info('[FUNNEL GUIDE]   5. ADD TO ITINERARY → back to Q2T');
    logger.info('[FUNNEL GUIDE] Your clicks → logged as [GUIDE USER] / [GUIDE API] in this terminal');
    logger.info('[FUNNEL GUIDE] Trace + video saved under test-results/ when you click Resume');
    logger.info('='.repeat(60));

    // eslint-disable-next-line no-console
    console.log(
      '\n🎯 GUIDE MODE: Review page loaded.\n' +
        '   Click through the flow — navigations & APIs log to this terminal.\n' +
        '   When done (through Submit Request), click Resume in Playwright Inspector.\n'
    );
    await this.page.pause();

    logger.info(`[FUNNEL GUIDE] Resumed — final URL: ${this.page.url()}`);
  }

  /** Log navigations + APIs for dynamic debug / guide (agent reads terminal) */
  enableDynamicSessionLogging(): void {
    this.attachGuideSessionListeners();
  }

  /** Log navigations and funnel/requisition APIs while user drives the browser manually */
  private attachGuideSessionListeners(): void {
    this.page.on('framenavigated', (frame) => {
      if (frame === this.page.mainFrame()) {
        logger.info(`[GUIDE USER] Navigated → ${frame.url()}`);
      }
    });

    this.page.on('response', (res) => {
      const url = res.url();
      if (
        url.includes('/api/v1/') ||
        url.includes('/requisition/') ||
        url.includes('/funnel/')
      ) {
        logger.info(`[GUIDE API] ${res.request().method()} ${res.status()} ${url.split('?')[0]}`);
      }
    });

    this.page.on('console', (msg) => {
      if (msg.type() === 'error') {
        logger.warn(`[GUIDE BROWSER] console.error: ${msg.text().slice(0, 200)}`);
      }
    });
  }

  /**
   * Fill empty required traveller fields, set primary, CONTINUE, ADD TO ITINERARY
   */
  async completeTravellerAndAddToItinerary(): Promise<void> {
    await this.addAdultTravellerIfNeeded();
    await this.fillExpandedTravellerDetails();
    await this.fillBookingContactDetails();
    await this.setPrimaryTravellerIfNeeded();
    await this.assertRequiredTravellerFieldsFilled();
    await this.clickContinueOnTravellerForm();
    await this.clickAddToItineraryAndReturnToQ2T();
  }

  /**
   * Personal Travel INT — traveller + Skip to Acknowledgement until PROCEED TO PAY →
   * click pay → payment peek (~2s) → close (do not complete payment).
   */
  async completeTravellerSkipSeatsUntilProceedToPay(options?: {
    firstName?: string;
    lastName?: string;
  }): Promise<void> {
    const firstName = options?.firstName ?? 'Test';
    const lastName = options?.lastName ?? 'Test';

    await this.addAdultTravellerIfNeeded();
    await fillTravellerFirstLastNameIfShown(this.page, firstName, lastName);
    await this.fillExpandedTravellerDetails();
    await this.fillBookingContactDetails();
    await this.setPrimaryTravellerIfNeeded();
    await this.assertRequiredTravellerFieldsFilled();

    await this.ensureTravellerAddedBeforeContinue();
    const continueBtn = this.loc.reviewContinue;
    await continueBtn.scrollIntoViewIfNeeded();
    await continueBtn.waitFor({ state: 'visible', timeout: T.page });
    await continueBtn.click();
    logger.info('[FUNNEL REVIEW][PERSONAL] Clicked CONTINUE on traveller form');
    await this.confirmReviewDetailsModal();

    if (!(await this.isProceedToPayVisible())) {
      await this.completeSeatsAndMealsForPersonalPay();
    }

    const proceedToPay = this.loc.proceedToPay;
    await proceedToPay.waitFor({ state: 'visible', timeout: T.page });
    await clickPayCtaAndPeekPaymentPage(this.page, proceedToPay, 'PROCEED TO PAY');
    logger.info('[FUNNEL REVIEW][PERSONAL] Payment peeked + closed — done');
  }

  private async isProceedToPayVisible(): Promise<boolean> {
    return this.loc.proceedToPay.isVisible({ timeout: T.probe }).catch(() => false);
  }

  /** Skip seats/meals; terminal CTA is PROCEED TO PAY (not ADD TO ITINERARY) */
  private async completeSeatsAndMealsForPersonalPay(): Promise<void> {
    if (await this.isProceedToPayVisible()) {
      return;
    }

    const seatsHeading = this.loc.seatsAndMealsHeading;
    if (await seatsHeading.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      logger.info('[FUNNEL REVIEW][PERSONAL] Seats and Meals — Skip to Acknowledgement');
      await seatsHeading.scrollIntoViewIfNeeded().catch(() => null);

      const skipLink = this.loc.skipToAckLink;
      const skipText = this.loc.skipToAckText;
      if (await skipLink.isVisible({ timeout: T.probeLong }).catch(() => false)) {
        await skipLink.click();
      } else if (await skipText.isVisible({ timeout: T.probe }).catch(() => false)) {
        await skipText.click();
      } else {
        const seatFooterContinue = this.loc.seatFooterContinueSmall;
        if (await seatFooterContinue.isVisible({ timeout: T.probeLong }).catch(() => false)) {
          await seatFooterContinue.click();
        }
      }
      await this.advanceThroughSeatMealFooter();
      await this.confirmContinueAnywayModalIfShown();
    }

    // Some personal flows show PROCEED TO PAY without seat map
    if (!(await this.isProceedToPayVisible())) {
      const pay = this.loc.proceedToPay;
      if (await pay.isVisible({ timeout: T.probeLong }).catch(() => false)) {
        return;
      }
      // Last resort: click skip text again if still on page
      const skipText = this.loc.skipToAckText;
      if (await skipText.isVisible({ timeout: T.probe }).catch(() => false)) {
        await skipText.click();
        await this.confirmContinueAnywayModalIfShown();
      }
    }
  }

  /**
   * B2B PaxItem: click label.pax-selector-checkbox (input display:none). Fast — no API re-wait.
   */
  private async addAdultTravellerIfNeeded(): Promise<void> {
    const addedStatus = this.loc.travellerAddedCounter;
    const statusText = ((await addedStatus.textContent().catch(() => '')) ?? '').trim();

    if (/\b[1-9]\d*\s*\/\s*\d+\s+added\b/i.test(statusText)) {
      logger.info(`[FUNNEL REVIEW] Traveller already added: ${statusText}`);
      return;
    }
    if (await travellerFormRoot(this.page).isVisible({ timeout: T.probe }).catch(() => false)) {
      logger.info('[FUNNEL REVIEW] Traveller form already expanded');
      return;
    }

    logger.info(`[FUNNEL REVIEW] Selecting saved pax (${statusText || '0/N'})`);
    await this.page.getByText(/^Traveller Details$/i).first().scrollIntoViewIfNeeded().catch(() => null);

    if (isProductionEnvironment(this.page.url())) {
      const matched = await selectSavedTravellerByNamePattern(
        this.page,
        this.loc.travellerPaxSelectorLabel,
        this.loc.travellerOptionsList,
        FUNNEL_INT_PROD.traveller.paxLabelPattern
      );
      if (!matched) {
        await selectFirstSavedTraveller(
          this.page,
          this.loc.travellerPaxSelectorLabel.first(),
          this.loc.travellerOptionsList
        );
      }
    } else {
      await selectFirstSavedTraveller(
        this.page,
        this.loc.travellerPaxSelectorLabel.first(),
        this.loc.travellerOptionsList
      );
    }

    const after = ((await addedStatus.textContent().catch(() => '')) ?? '').trim();
    logger.info(`[FUNNEL REVIEW] After pax select: ${after || 'form expanded'}`);
  }

  private async isTravellerNotYetAdded(): Promise<boolean> {
    const statusText = ((await this.loc.travellerAddedCounter.textContent().catch(() => '')) ?? '').trim();
    if (!/\b0\s*\/\s*\d+\s+added\b/i.test(statusText)) {
      return false;
    }
    return !(await travellerFormRoot(this.page).isVisible({ timeout: T.probeFast }).catch(() => false));
  }

  private async ensureTravellerAddedBeforeContinue(): Promise<void> {
    if (!(await this.isTravellerNotYetAdded())) {
      return;
    }
    logger.warn('[FUNNEL REVIEW] Still 0/N added before CONTINUE — retry traveller checkbox + form fill');
    await this.addAdultTravellerIfNeeded();
    await this.fillExpandedTravellerDetails();
    await this.fillBookingContactDetails();
    await this.setPrimaryTravellerIfNeeded();

    if (await this.isTravellerNotYetAdded()) {
      throw new Error(
        'Traveller still 0/N added — check adult checkbox (e.g. SID SRI) and passport fields before CONTINUE'
      );
    }
  }

  /** INT expanded panel — gender/DOB/passport via B2B RHF components (see funnel-traveller-form-fill.ts) */
  private async fillExpandedTravellerDetails(): Promise<void> {
    if (isProductionEnvironment(this.page.url())) {
      await fillTravellerFirstLastNameIfShown(
        this.page,
        FUNNEL_INT_PROD.traveller.firstName,
        FUNNEL_INT_PROD.traveller.lastName
      );
    }
    await fillB2BTravellerExpandedForm(this.page, FUNNEL_INT_SANITY.traveller);
  }

  /**
   * "Booking details will be sent to" — separate Mobile No from traveller panel
   */
  private async fillBookingContactDetails(): Promise<void> {
    const { mobile, email } = FUNNEL_INT_SANITY.bookingContact;
    await this.fillMobileFieldInSection(/booking details will be sent to/i, mobile);

    const bookingSection = this.page.locator('*').filter({ hasText: /booking details will be sent to/i }).first();
    const emailInput = bookingSection.getByRole('textbox', { name: /^email$/i }).first();
    if (await emailInput.isVisible({ timeout: T.probe }).catch(() => false)) {
      if (!(await emailInput.inputValue().catch(() => '')).trim()) {
        await emailInput.fill(email);
        logger.info('[FUNNEL REVIEW] Filled booking Email');
      }
    }
  }

  private async fillMobileFieldInSection(sectionLabel: RegExp, value: string): Promise<void> {
    const section = this.page.locator('*').filter({ hasText: sectionLabel }).first();
    if (!(await section.isVisible({ timeout: T.probe }).catch(() => false))) {
      return;
    }

    const mobileInputs = section.getByRole('textbox', { name: /^mobile no/i });
    const count = await mobileInputs.count();
    for (let i = 0; i < count; i++) {
      const input = mobileInputs.nth(i);
      if (!(await input.isVisible().catch(() => false)) || (await input.isDisabled().catch(() => false))) {
        continue;
      }
      if ((await input.inputValue().catch(() => '')).trim()) {
        continue;
      }
      await input.fill(value);
      logger.info(`[FUNNEL REVIEW] Filled Mobile No in "${sectionLabel.source}"`);
    }
  }

  private async assertRequiredTravellerFieldsFilled(): Promise<boolean> {
    if (!(await hasTravellerValidationErrors(this.page))) {
      return true;
    }

    logger.warn('[FUNNEL REVIEW] Validation errors after fill — retry traveller form once');
    if (isProductionEnvironment(this.page.url())) {
      await fillTravellerFirstLastNameIfShown(
        this.page,
        FUNNEL_INT_PROD.traveller.firstName,
        FUNNEL_INT_PROD.traveller.lastName
      );
    }
    await fillB2BTravellerExpandedForm(this.page, FUNNEL_INT_SANITY.traveller);
    if (!(await hasTravellerValidationErrors(this.page))) {
      return true;
    }

    const form = travellerFormRoot(this.page);
    const requiredErrors = form.getByText(/this field is required/i);
    const errorCount = await requiredErrors.count();
    if (errorCount === 0) {
      return true;
    }

    const labels: string[] = [];
    for (let i = 0; i < errorCount; i++) {
      const err = requiredErrors.nth(i);
      const parentText =
        (await err.locator('xpath=ancestor::*[position()<=3]').textContent().catch(() => '')) || '';
      labels.push(parentText.trim().slice(0, 120));
    }

    const summary = `${errorCount} required field(s) still empty: ${labels.join(' | ')}`;
    logger.error(`[FUNNEL REVIEW] ${summary}`);
    await this.freezeForUserHelp(summary, 'error', [
      'Fill missing fields in the browser (Passport Country, Mobile No, DOB, etc.)',
      'Then click Resume — script will re-check before CONTINUE',
    ]);
    return false;
  }

  /** User may complete funnel manually during debug pause — detect Q2T return */
  private isOnQ2TCreateRequest(): boolean {
    return /\/createRequest/.test(this.page.url());
  }

  private isOnQ2TRequestDetails(): boolean {
    return /\/requestDetails/.test(this.page.url());
  }

  /**
   * @param kind `error` = something failed; `checkpoint` = intentional stop to verify before next step
   */
  private async freezeForUserHelp(
    reason: string,
    kind: 'error' | 'checkpoint' = 'error',
    hints: string[] = []
  ): Promise<void> {
    if (process.env.PAUSE_ON_FAILURE !== 'true') {
      if (kind === 'error') {
        throw new Error(reason);
      }
      return;
    }

    const tag = kind === 'checkpoint' ? 'FUNNEL CHECKPOINT' : 'FUNNEL STUCK';
    const logFn = kind === 'checkpoint' ? logger.info.bind(logger) : logger.error.bind(logger);

    logFn('='.repeat(60));
    logFn(`[${tag}] BROWSER PAUSED — same session, no new login`);
    logFn(`[${tag}] ${kind === 'checkpoint' ? 'Verify' : 'Error'}: ${reason}`);
    logFn(`[${tag}] URL: ${this.page.url()}`);
    for (const hint of hints) {
      logFn(`[${tag}] → ${hint}`);
    }
    logFn(`[${tag}] Fix in browser if needed, tell the agent what you see, then click Resume in Playwright Inspector`);
    logFn('='.repeat(60));

    const emoji = kind === 'checkpoint' ? '🔍' : '⏸️';
    const label = kind === 'checkpoint' ? 'CHECKPOINT' : 'STUCK — need your help';
    // eslint-disable-next-line no-console
    console.log(
      `\n${emoji}  ${label}: ${reason}\n` +
        (hints.length ? hints.map((h) => `   • ${h}`).join('\n') + '\n' : '') +
        '   Click Resume in Playwright Inspector when ready to continue.\n'
    );
    await this.page.pause();
  }

  /** After debug pause, re-check a condition; poll until ok or Q2T redirect */
  private async waitAfterUserHelp<T>(
    reason: string,
    check: () => Promise<T>,
    isOk: (value: T) => boolean,
    hints: string[] = []
  ): Promise<T> {
    const escapeIfOnQ2T = async (): Promise<T | null> => {
      if (this.isOnQ2TCreateRequest() || this.isOnQ2TRequestDetails()) {
        logger.info(`[FUNNEL REVIEW] User completed funnel manually — now at ${this.page.url()}`);
        return check();
      }
      return null;
    };

    let value = await check();
    if (isOk(value)) {
      return value;
    }

    const escaped = await escapeIfOnQ2T();
    if (escaped !== null) {
      return escaped;
    }

    await this.freezeForUserHelp(reason, 'error', hints);

    const deadline = Date.now() + T.verySlow;
    let lastReminderAt = Date.now();
    while (Date.now() < deadline) {
      const manual = await escapeIfOnQ2T();
      if (manual !== null) {
        return manual;
      }

      value = await check();
      if (isOk(value)) {
        return value;
      }

      if (Date.now() - lastReminderAt > 30_000) {
        logger.info(`[FUNNEL STUCK] Still waiting: ${reason} — ${this.page.url()}`);
        await this.page.pause().catch(() => null);
        lastReminderAt = Date.now();
      }

      await this.page.waitForTimeout(PAUSE.long);
    }

    throw new Error(`Timed out after manual help: ${reason}`);
  }

  private async setPrimaryTravellerIfNeeded(): Promise<void> {
    const makePrimaryLink = this.loc.makePrimaryLink.or(
      this.page.getByText(/make primary|set as primary/i)
    );

    if (await makePrimaryLink.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await makePrimaryLink.click();
      logger.info('[FUNNEL REVIEW] Clicked Make Primary link');
      await makePrimaryLink.waitFor({ state: 'hidden', timeout: T.probeLong }).catch(() => null);
      return;
    }

    const checkboxes = this.loc.travellerPaxCheckboxInput;
    const cbCount = await checkboxes.count();
    for (let i = 0; i < cbCount; i++) {
      const cb = checkboxes.nth(i);
      const rowText =
        (await cb.locator('xpath=ancestor::label').textContent().catch(() => '')) ||
        (await cb.locator('xpath=ancestor::*[position()<=4]').textContent().catch(() => '')) ||
        '';
      if (/primary/i.test(rowText)) {
        if (!(await cb.isChecked().catch(() => false))) {
          await cb.check({ force: true });
          logger.info('[FUNNEL REVIEW] Checked primary traveller checkbox');
        }
        return;
      }
    }

    if (cbCount > 0 && !(await checkboxes.first().isChecked().catch(() => false))) {
      await checkboxes.first().check({ force: true });
      logger.info('[FUNNEL REVIEW] Checked first pax checkbox (hidden RHFCheckBox)');
    }
  }

  private async isAddToItineraryVisible(): Promise<boolean> {
    return this.loc.addToItinerary.isVisible({ timeout: T.probe }).catch(() => false);
  }

  private async clickContinueOnTravellerForm(): Promise<void> {
    await this.ensureTravellerAddedBeforeContinue();

    const continueBtn = this.loc.reviewContinue;
    await continueBtn.scrollIntoViewIfNeeded();
    await continueBtn.waitFor({ state: 'visible', timeout: T.page });

    const validateCapture = this.page
      .waitForResponse(
        (res) =>
          res.url().includes(API_ENDPOINTS.FUNNEL_TRAVELLER_VALIDATE) &&
          res.request().method() === 'POST',
        { timeout: T.slow }
      )
      .catch(() => null);

    await continueBtn.click();
    logger.info('[FUNNEL REVIEW] Clicked CONTINUE on traveller form');
    await validateCapture;

    await this.confirmReviewDetailsModal();
    await this.completeSeatsAndMealsIfNeeded();

    if (this.isOnQ2TCreateRequest()) {
      logger.info('[FUNNEL REVIEW] Redirected to Q2T after CONTINUE/CONFIRM — skipping ADD TO ITINERARY wait');
      return;
    }

    if (await this.isAddToItineraryVisible()) {
      logger.info('[FUNNEL REVIEW] ADD TO ITINERARY ready — skip wait loop');
      return;
    }

    const addToItineraryBtn = this.loc.addToItinerary;
    await addToItineraryBtn.waitFor({ state: 'visible', timeout: T.page }).catch(() => null);
  }

  /**
   * B2B review step after traveller CONFIRM — skip seat/meal selection, go to Acknowledgement
   */
  private async completeSeatsAndMealsIfNeeded(): Promise<void> {
    if (await this.isAddToItineraryVisible()) {
      logger.info('[FUNNEL REVIEW] ADD TO ITINERARY already on screen — skip seats/meals');
      return;
    }

    if (await this.isTravellerNotYetAdded()) {
      logger.warn('[FUNNEL REVIEW] Still on Traveller Details (0/N added) — cannot skip to Seats/Meals yet');
      return;
    }

    const seatsHeading = this.loc.seatsAndMealsHeading;
    if (!(await seatsHeading.isVisible({ timeout: T.probeLong }).catch(() => false))) {
      return;
    }

    logger.info('[FUNNEL REVIEW] Seats and Meals — skip selection, proceed to Acknowledgement');
    await seatsHeading.scrollIntoViewIfNeeded().catch(() => null);

    const status = await this.getSeatSelectionLabel();
    if (status && !/^0 of/i.test(status)) {
      logger.info(`[FUNNEL REVIEW] Seats already selected: ${status}`);
      await this.advanceThroughSeatMealFooter();
    } else {
      await this.proceedPastSeatsWithoutSelection();
    }

    const addToItineraryVisible = await this.isAddToItineraryVisible();
    if (addToItineraryVisible) {
      logger.info('[FUNNEL REVIEW] ADD TO ITINERARY visible after skip flow');
      return;
    }

    await this.loc.addToItinerary.waitFor({ state: 'visible', timeout: T.element }).catch(() => {
      logger.warn('[FUNNEL REVIEW] ADD TO ITINERARY not visible after skip flow');
    });
  }

  private async getSeatSelectionLabel(): Promise<string | null> {
    const el = this.loc.seatSelectionLabel;
    if (!(await el.isVisible({ timeout: T.probe }).catch(() => false))) {
      return null;
    }
    return ((await el.textContent()) ?? '').trim() || null;
  }

  /** B2B mybiz footer: Skip to Acknowledgement → CONTINUE → Continue Anyway → ADD TO ITINERARY */
  private async proceedPastSeatsWithoutSelection(): Promise<boolean> {
    logger.info('[FUNNEL REVIEW] Skip to Acknowledgement (no seat/meal selection)');

    const skipLink = this.loc.skipToAckLink;
    const skipText = this.loc.skipToAckText;

    if (await skipLink.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await skipLink.scrollIntoViewIfNeeded();
      await skipLink.click();
      logger.info('[FUNNEL REVIEW] Clicked Skip to Acknowledgement/Addons link');
    } else if (await skipText.isVisible({ timeout: T.probe }).catch(() => false)) {
      await skipText.scrollIntoViewIfNeeded();
      await skipText.click();
      logger.info('[FUNNEL REVIEW] Clicked Skip to Acknowledgement/Addons text');
    } else {
      const seatFooterContinue = this.loc.seatFooterContinueSmall;
      if (!(await seatFooterContinue.isVisible({ timeout: T.probeLong }).catch(() => false))) {
        logger.warn('[FUNNEL REVIEW] Neither Skip to Acknowledgement nor seat footer CONTINUE found');
        return false;
      }
      await seatFooterContinue.scrollIntoViewIfNeeded();
      await seatFooterContinue.click();
      logger.info('[FUNNEL REVIEW] Clicked seat footer CONTINUE');
    }

    await this.advanceThroughSeatMealFooter();
    await this.confirmContinueAnywayModalIfShown();

    return this.loc.addToItinerary
      .waitFor({ state: 'visible', timeout: T.element })
      .then(() => true)
      .catch(() => false);
  }

  /**
   * Inspector-recorded seat/meal footer: CONTINUE → CONTINUE → Continue Anyway modal
   * Source: B2B reviewAddonPopup.service.ts (config.continueAnyway)
   */
  private async advanceThroughSeatMealFooter(): Promise<void> {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (
        await this.loc.addToItinerary
          .isVisible({ timeout: T.probe })
          .catch(() => false)
      ) {
        return;
      }

      const seatContinue = this.loc.seatFooterContinue;
      if (!(await seatContinue.isVisible({ timeout: T.probe }).catch(() => false))) {
        break;
      }
      await seatContinue.scrollIntoViewIfNeeded();
      await seatContinue.click();
      logger.info(`[FUNNEL REVIEW] Seat/meal footer CONTINUE #${attempt + 1}`);
      await this.confirmContinueAnywayModalIfShown();
    }
    await this.confirmContinueAnywayModalIfShown();
  }

  /**
   * Review Addons / seat-skip modal — lob shows CONTINUE ANYWAY after ADD TO ITINERARY
   * (same as personal pay peek). Wait up to waitMs for first paint, click, then short re-check.
   */
  private async confirmContinueAnywayModalIfShown(waitMs = T.probeLong): Promise<void> {
    const continueAnyway = this.page
      .getByRole('button', { name: /continue\s*anyway/i })
      .first();
    if (!(await continueAnyway.isVisible({ timeout: waitMs }).catch(() => false))) {
      return;
    }
    await continueAnyway.click({ force: true });
    logger.info('[FUNNEL REVIEW] Clicked CONTINUE ANYWAY (Review Addons)');
    await this.page.waitForTimeout(PAUSE.short);
    if (await continueAnyway.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await continueAnyway.click({ force: true });
      logger.info('[FUNNEL REVIEW] Clicked CONTINUE ANYWAY again');
    }
  }

  private async hasSelectableSeatOnMap(): Promise<boolean> {
    if (!(await this.loc.seatMapRoot.isVisible({ timeout: T.probeLong }).catch(() => false))) {
      return false;
    }
    const iconCount = await this.loc.availableSeatByIcon.count().catch(() => 0);
    const cellCount = await this.loc.availableSeatCell.count().catch(() => 0);
    return iconCount > 0 || cellCount > 0;
  }

  /** Pick first available seat on CCU-DAC map; wait for select API + "1 of N" label */
  private async selectFirstAvailableSeat(): Promise<boolean> {
    if (!(await this.loc.seatMapRoot.isVisible({ timeout: T.probeLong }).catch(() => false))) {
      return false;
    }

    await this.loc.seatMapRoot.scrollIntoViewIfNeeded();

    const seatLocators = [this.loc.availableSeatByIcon, this.loc.availableSeatCell];
    const maxAttemptsPerLocator = 3;
    for (const locator of seatLocators) {
      const count = await locator.count().catch(() => 0);
      for (let i = 0; i < Math.min(count, maxAttemptsPerLocator); i++) {
        const seat = locator.nth(i);
        if (!(await seat.isVisible({ timeout: T.probeFast }).catch(() => false))) {
          continue;
        }

        const seatSelectApi = this.page
          .waitForResponse(
            (res) =>
              res.url().includes(API_ENDPOINTS.FUNNEL_SELECT_SEAT) &&
              res.request().method() === 'POST' &&
              res.status() >= 200 &&
              res.status() < 300,
            { timeout: T.element }
          )
          .catch(() => null);

        await seat.scrollIntoViewIfNeeded().catch(() => null);
        await seat.click({ timeout: T.probeLong });
        logger.info(`[FUNNEL REVIEW] Clicked seat cell #${i + 1} on B2B seat map`);
        await seatSelectApi;

        const label = await this.waitForSeatSelectedLabel(T.probeLong);
        if (label) {
          logger.info(`[FUNNEL REVIEW] Seat selected: ${label}`);
          return true;
        }
      }
    }

    return false;
  }

  private async waitForSeatSelectedLabel(timeoutMs: number): Promise<string | null> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const label = await this.getSeatSelectionLabel();
      if (label && !/^0 of/i.test(label)) {
        return label;
      }
      await this.page.waitForTimeout(PAUSE.short);
    }
    return null;
  }

  private async logSeatMapDebug(): Promise<void> {
    const seatWprSample = await this.loc.seatMapCellSample
      .evaluateAll((nodes) =>
        nodes.slice(0, 16).map((n) => {
          const el = n as { className?: string; textContent?: string };
          const text = (el.textContent ?? '').trim().slice(0, 8);
          return `${String(el.className ?? '').slice(0, 60)}${text ? ` [${text}]` : ''}`;
        })
      )
      .catch(() => [] as string[]);
    logger.warn(
      `[FUNNEL REVIEW] Seat map debug (.seatWpr samples): ${seatWprSample.join(' | ') || 'none — is .seatSelctrWpr visible?'}`
    );
  }

  /**
   * After CONTINUE validate — "Review Details" modal with EDIT / CONFIRM
   */
  private async confirmReviewDetailsModal(): Promise<boolean> {
    const reviewDetailsHeading = this.loc.reviewDetailsHeading;

    const modalVisible = await reviewDetailsHeading
      .waitFor({ state: 'visible', timeout: T.page })
      .then(() => true)
      .catch(() => false);

    if (!modalVisible) {
      logger.info('[FUNNEL REVIEW] Review Details modal not shown — skipping CONFIRM');
      return false;
    }

    // Modal is a custom overlay — not always role="dialog" or *modal* class
    const modalRoot = reviewDetailsHeading.locator('xpath=ancestor::*[position()<=12]').last();
    let confirmBtn = modalRoot.getByRole('button', { name: /^CONFIRM$/i }).first();
    if (!(await confirmBtn.isVisible({ timeout: T.probe }).catch(() => false))) {
      confirmBtn = this.loc.reviewConfirm;
    }

    logger.info('[FUNNEL REVIEW] Review Details modal visible — clicking CONFIRM');
    await confirmBtn.waitFor({ state: 'visible', timeout: T.element });
    await confirmBtn.click();
    logger.info('[FUNNEL REVIEW] Clicked CONFIRM on Review Details modal');

    await reviewDetailsHeading.waitFor({ state: 'hidden', timeout: T.element }).catch(() => {
      logger.warn('[FUNNEL REVIEW] Review Details modal still visible after CONFIRM');
    });
    return true;
  }

  private async clickAddToItineraryAndReturnToQ2T(): Promise<void> {
    if (this.isOnQ2TCreateRequest()) {
      logger.info(`[FUNNEL REVIEW] Already on Q2T createRequest — skip ADD TO ITINERARY: ${this.page.url()}`);
      return;
    }
    if (this.isOnQ2TRequestDetails()) {
      logger.info(`[FUNNEL REVIEW] Already on requestDetails — funnel + submit done: ${this.page.url()}`);
      return;
    }

    const addToItineraryBtn = this.loc.addToItinerary;
    if (await this.isAddToItineraryVisible()) {
      logger.info('[FUNNEL REVIEW] ADD TO ITINERARY visible — clicking now');
    } else {
      await addToItineraryBtn.waitFor({ state: 'visible', timeout: T.page });
    }

    await addToItineraryBtn.scrollIntoViewIfNeeded();
    await this.confirmContinueAnywayModalIfShown();

    // Mint-path probe BEFORE ADD (review state still live) — same API CB uses in ADD step ①
    if (!this.lastCapturedBookingId) {
      await this.resolveBookingIdViaOrchIfNeeded();
    }

    const captured = await captureBookingIdDuring(this.page, async () => {
      const addCapturePromise = this.page.waitForResponse(
        (res) => res.url().includes(API_ENDPOINTS.FUNNEL_ADD_TO_ITINERARY),
        { timeout: T.slow }
      );

      await addToItineraryBtn.click();
      logger.info('[FUNNEL REVIEW] Clicked ADD TO ITINERARY');

      // Lob DOM: Review Addons modal often opens *after* ADD click — must dismiss
      // CONTINUE ANYWAY or nav to createRequest never starts.
      await this.confirmContinueAnywayModalIfShown(T.probeSlow);

      const sendRequestBtn = this.loc.sendRequest;
      if (await sendRequestBtn.isVisible({ timeout: T.probeLong }).catch(() => false)) {
        await sendRequestBtn.click();
        logger.info('[FUNNEL REVIEW] Confirmed policy deviation via SEND REQUEST');
      }

      // Modal can reappear after SEND REQUEST / slow paint
      await this.confirmContinueAnywayModalIfShown(T.probeLong);

      // Lob often redirects without FUNNEL_ADD_TO_ITINERARY URL — don't block on the add API
      const addWaitMs = T.page;
      const addResponse = await Promise.race([
        addCapturePromise.catch(() => null),
        this.page
          .waitForURL(/\/createRequest/, { timeout: addWaitMs })
          .then(() => null)
          .catch(() => null),
      ]);

      await this.reportAddToItineraryResult(addResponse);

      // Disabled + spinner at this point never recovers; the later redirect waits would blow the test budget.
      if (!this.isOnQ2TCreateRequest()) {
        await this.confirmContinueAnywayModalIfShown(T.probe);
        if (await addToItineraryBtn.isDisabled({ timeout: T.probe }).catch(() => false)) {
          throw new Error(
            `ADD TO ITINERARY stuck loading ${Math.round(addWaitMs / 1000)}s after click — ${addResponse ? `add API HTTP ${addResponse.status()}` : 'no add API response'}, still on lob: ${this.page.url()}`
          );
        }
      }

      const fromAdd = await extractBookingIdFromPlaywrightResponse(addResponse);
      if (fromAdd) {
        this.lastCapturedBookingId = fromAdd;
      }

      if (process.env.STOP_AFTER_ADD_TO_ITINERARY === 'true') {
        await this.freezeForUserHelp('ADD TO ITINERARY clicked — checkpoint', 'checkpoint', [
          'Check terminal logs for API response / bookingId',
          'Click Resume to continue Step 5',
        ]);
      }

      // If still on lob (nav timed out), try Continue Anyway once more then re-wait
      if (!this.isOnQ2TCreateRequest()) {
        await this.confirmContinueAnywayModalIfShown(T.probeSlow);
        await this.page.waitForURL(/\/createRequest/, { timeout: T.page }).catch(() => null);
      }
    });

    if (captured) {
      this.lastCapturedBookingId = captured;
      this.bookingIdSource = 'browser-network';
    }
    if (!this.lastCapturedBookingId) {
      const fromNav = extractBookingIdFromUrl(this.page.url());
      if (fromNav) {
        this.lastCapturedBookingId = fromNav;
        this.bookingIdSource = 'page-url';
      }
    }

    // CB → browser returns only { redirectUrl }; bookingId is orch S2S — fetch via orch API
    if (!this.lastCapturedBookingId) {
      await this.resolveBookingIdViaOrchIfNeeded();
    }

    if (this.lastCapturedBookingId) {
      logger.info(
        `[FUNNEL REVIEW] bookingId for prefix check: ${this.lastCapturedBookingId} (source=${this.bookingIdSource})`
      );
    } else {
      logger.warn(
        '[FUNNEL REVIEW] ⚠️ HIGH: no bookingId — browser empty + orch call failed/missing FLIGHTS_ORCH_BASE_URL'
      );
    }

    if (!this.isOnQ2TCreateRequest()) {
      await this.page.waitForURL(/\/createRequest/, { timeout: T.page }).catch(() => {
        throw new Error('Not back on Q2T /createRequest after ADD TO ITINERARY');
      });
    }
    logger.info(`[FUNNEL REVIEW] Returned to Q2T create request: ${this.page.url()}`);
  }

  private async reportAddToItineraryResult(
    response: import('@playwright/test').Response | null
  ): Promise<string> {
    if (!response) {
      if (this.isOnQ2TCreateRequest()) {
        logger.info('[FUNNEL REVIEW] ADD TO ITINERARY OK — redirected to Q2T (API not captured)');
        return 'ADD TO ITINERARY OK — Q2T redirect';
      }
      logger.warn('[FUNNEL REVIEW] ADD TO ITINERARY — no API captured (check Network tab)');
      return 'ADD TO ITINERARY — no API captured';
    }

    const status = response.status();
    if (status >= 200 && status < 300 && this.isOnQ2TCreateRequest()) {
      logger.info(`[FUNNEL REVIEW] ADD TO ITINERARY OK — HTTP ${status}, on Q2T createRequest`);
      return `ADD TO ITINERARY OK — HTTP ${status}`;
    }

    let bodySnippet = '';
    try {
      const body = await response.json();
      bodySnippet = JSON.stringify(body).slice(0, 800);
      const ok =
        status >= 200 &&
        status < 300 &&
        (body?.status?.toLowerCase?.() === 'success' ||
          body?.success === true ||
          body?.data != null);
      if (ok) {
        logger.info(`[FUNNEL REVIEW] ADD TO ITINERARY API OK — HTTP ${status}: ${bodySnippet}`);
        return `ADD TO ITINERARY API OK — HTTP ${status}`;
      }
      logger.error(`[FUNNEL REVIEW] ADD TO ITINERARY API error — HTTP ${status}: ${bodySnippet}`);
      return `ADD TO ITINERARY API error — HTTP ${status}: ${bodySnippet}`;
    } catch {
      bodySnippet = (await response.text().catch(() => '')).slice(0, 800);
      if (status >= 200 && status < 300) {
        logger.info(`[FUNNEL REVIEW] ADD TO ITINERARY HTTP ${status} (non-JSON body)`);
        return `ADD TO ITINERARY HTTP ${status}`;
      }
      logger.error(`[FUNNEL REVIEW] ADD TO ITINERARY API — HTTP ${status}: ${bodySnippet}`);
      return `ADD TO ITINERARY API — HTTP ${status}: ${bodySnippet}`;
    }
  }
}
