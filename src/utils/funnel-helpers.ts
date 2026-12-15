/**
 * MyBiz International Funnel helpers
 * Based on Corp-Q2T-CBackend SaveWidgetDataProcessor + BELobRedirectionLink
 * and Q2T/web-server Requisition.php airRedirectNewFunnel handling
 *
 * Organic (legacy) INT funnel: /frontend/airlineservices/intWithAvailabilty/
 * — orgs without MyBiz INT funnel enabled (Flight Availability + travel desk modal)
 */

import type { Page, TestInfo } from '@playwright/test';
import logger from './logger';
import { dismissDuplicateRequestModalIfShown } from './modal-handlers';
import { T, PAUSE } from '../config/timeouts';

export interface RdbSection {
  air?: string;
  accommodation?: string;
  mmtAirRedirect?: boolean | { official?: { domestic?: boolean; intl?: boolean } };
  redirectFormData?: {
    tripId?: string;
    serviceId?: string;
    flowType?: string;
    failureRedirect?: string;
    isForwardFlow?: boolean;
  };
}

/**
 * Returns true when save response indicates MyBiz international funnel redirect
 * (mmtAirRedirect flag or redirectFormData present — not legacy air URL only)
 */
export function isMmtIntlFunnelRedirect(rdbSection: RdbSection | undefined): boolean {
  if (!rdbSection) {
    return false;
  }

  if (rdbSection.redirectFormData) {
    return true;
  }

  if (rdbSection.mmtAirRedirect === true) {
    return true;
  }

  const mmtConfig = rdbSection.mmtAirRedirect;
  if (mmtConfig && typeof mmtConfig === 'object' && mmtConfig.official?.intl === true) {
    return true;
  }

  return false;
}

/**
 * Returns true when legacy direct air URL redirect is used (not MyBiz funnel)
 */
export function isLegacyAirRedirect(rdbSection: RdbSection | undefined): boolean {
  if (!rdbSection?.air || rdbSection.air.trim() === '') {
    return false;
  }
  return !isMmtIntlFunnelRedirect(rdbSection);
}

/** Legacy organic INT availability — MyBiz funnel NOT enabled for this org */
export const ORGANIC_INTL_FUNNEL_URL_PATTERN =
  /\/frontend\/airlineservices\/intwithavailabil/i;

export function isOrganicIntlFunnelUrl(url: string): boolean {
  return ORGANIC_INTL_FUNNEL_URL_PATTERN.test(url);
}

/**
 * If page is on organic INT funnel: attach full-page screenshot and fail with a clear message.
 * Expected for some orgs — not a test bug.
 */
export async function failIfOrganicIntlFunnel(page: Page, testInfo: TestInfo): Promise<void> {
  const url = page.url();
  if (!isOrganicIntlFunnelUrl(url)) {
    return;
  }

  await page
    .getByText(/flight availability/i)
    .first()
    .waitFor({ state: 'visible', timeout: T.element })
    .catch(() => null);

  await page
    .getByRole('button', { name: /^ok$/i })
    .first()
    .waitFor({ state: 'visible', timeout: T.element })
    .catch(() => null);

  const screenshot = await page.screenshot({ fullPage: true });
  await testInfo.attach('organic-intl-funnel-landing', {
    body: screenshot,
    contentType: 'image/png',
  });

  const description =
    'Org uses legacy organic INT funnel (MyBiz INT funnel not enabled). ' +
    `Landed on Flight Availability: ${url}`;
  testInfo.annotations.push({ type: 'organic-intl-funnel', description });

  logger.warn(`[FUNNEL] ${description}`);
  throw new Error(`ORGANIC_INTL_FUNNEL: ${description} — see Playwright attachment "organic-intl-funnel-landing"`);
}

/**
 * After Search Flights: wait for MyBiz listing OR fail fast on organic funnel (with screenshot).
 */
export async function waitForMyBizListingOrFailOrganic(
  page: Page,
  testInfo: TestInfo,
  timeoutMs = T.page
): Promise<void> {
  try {
    await page.waitForURL(
      (url) =>
        /\/funnel\/flights\/listing/.test(url.href) || isOrganicIntlFunnelUrl(url.href),
      { timeout: timeoutMs }
    );
  } catch (err) {
    if (isOrganicIntlFunnelUrl(page.url())) {
      await failIfOrganicIntlFunnel(page, testInfo);
    }
    throw err;
  }

  await failIfOrganicIntlFunnel(page, testInfo);

  if (!/\/funnel\/flights\/listing/.test(page.url())) {
    throw new Error(`Expected MyBiz listing URL but got: ${page.url()}`);
  }
}

/**
 * Search → wait listing (short). On createRequest + Flight Selection Pending, retry Select Flight + search.
 * Does NOT re-run login/requisition — avoids Playwright full-test retry.
 */
export async function searchAndReachMyBizListing(
  page: Page,
  testInfo: TestInfo,
  searchAction: () => Promise<void>,
  options: {
    isFlightSelectionPending: () => Promise<boolean>;
    openSelectFlightWidget: () => Promise<void>;
    listingTimeoutMs?: number;
    maxAttempts?: number;
  }
): Promise<void> {
  const listingTimeoutMs = options.listingTimeoutMs ?? T.page;
  const maxAttempts = options.maxAttempts ?? 2;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (attempt > 1) {
      logger.info('[FUNNEL] Listing not loaded — retry via Select Flight (no full E2E rerun)');
      await options.openSelectFlightWidget();
    }

    await searchAction();

    try {
      await waitForMyBizListingOrFailOrganic(page, testInfo, listingTimeoutMs);
      logger.info(`[FUNNEL] MyBiz listing OK on search attempt ${attempt}: ${page.url()}`);
      return;
    } catch (err) {
      if (isOrganicIntlFunnelUrl(page.url())) {
        throw err;
      }

      const canRetry = attempt < maxAttempts && (await options.isFlightSelectionPending());
      if (canRetry) {
        logger.warn(
          `[FUNNEL] Search attempt ${attempt} — still on createRequest (Flight Selection Pending), will retry`
        );
        continue;
      }

      const screenshot = await page.screenshot({ fullPage: true });
      await testInfo.attach('listing-redirect-failed', {
        body: screenshot,
        contentType: 'image/png',
      });
      throw new Error(
        `MyBiz listing not loaded after ${attempt} search attempt(s). URL: ${page.url()} — see attachment listing-redirect-failed`
      );
    }
  }
}

/** MyBiz DOM hotel funnel — save sets rdbSection.accommodation to /funnel/hotels/listing?... */
export function isMmtDomHotelFunnelRedirect(rdbSection: RdbSection | undefined): boolean {
  const url = rdbSection?.accommodation?.trim() ?? '';
  return url.includes('/funnel/hotels/');
}

/**
 * Non-availability: stay on /createRequest with Accommodation summary ("Hotel in Delhi")
 * + Proceed for review — no /funnel/hotels/listing redirect. Not a failure.
 * Screenshot evidence: staging createRequest Accommodation card after Search.
 */
export async function isHotelNonAvailabilityFlow(page: Page): Promise<boolean> {
  if (!/\/createRequest/.test(page.url())) {
    return false;
  }
  const pending = page.getByText(/hotel selection pending/i).first();
  if (await pending.isVisible({ timeout: T.probeFast }).catch(() => false)) {
    return false;
  }
  const hotelSummary = page.getByText(/Hotel in\s+\w+/i).first();
  if (!(await hotelSummary.isVisible({ timeout: T.probe }).catch(() => false))) {
    return false;
  }
  const proceed = page.getByRole('button', { name: /proceed for review/i }).first();
  return proceed.isVisible({ timeout: T.probe }).catch(() => false);
}

export type HotelPostSearchOutcome = 'mybiz_listing' | 'non_availability';

/**
 * After Search Accommodation: MyBiz listing OR non-availability on createRequest.
 */
export async function waitForHotelListingOrNonAvailability(
  page: Page,
  testInfo: TestInfo,
  timeoutMs = T.page
): Promise<HotelPostSearchOutcome> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // Capture evidence: Duplicate Request OKAY after Search Accommodation blocks listing redirect
    await dismissDuplicateRequestModalIfShown(page, 400);

    if (/\/funnel\/hotels\/listing/.test(page.url())) {
      return 'mybiz_listing';
    }
    if (await isHotelNonAvailabilityFlow(page)) {
      return 'non_availability';
    }
    await page.waitForTimeout(PAUSE.short);
  }

  const screenshot = await page.screenshot({ fullPage: true });
  await testInfo.attach('hotel-post-search-outcome-unknown', {
    body: screenshot,
    contentType: 'image/png',
  });
  throw new Error(
    `Neither MyBiz hotel listing nor non-availability Accommodation card within ${timeoutMs}ms. ` +
      `URL: ${page.url()} — see attachment hotel-post-search-outcome-unknown`
  );
}

export async function waitForMyBizHotelListing(
  page: Page,
  testInfo: TestInfo,
  timeoutMs = T.page
): Promise<void> {
  try {
    await page.waitForURL(/\/funnel\/hotels\/listing/, { timeout: timeoutMs });
  } catch {
    const screenshot = await page.screenshot({ fullPage: true });
    await testInfo.attach('hotel-listing-redirect-failed', {
      body: screenshot,
      contentType: 'image/png',
    });
    throw new Error(
      `MyBiz hotel listing not loaded within ${timeoutMs}ms. URL: ${page.url()} — see attachment hotel-listing-redirect-failed`
    );
  }

  if (!/\/funnel\/hotels\/listing/.test(page.url())) {
    throw new Error(`Expected MyBiz hotel listing URL but got: ${page.url()}`);
  }
}

/**
 * Search Accommodation → MyBiz listing | non-availability createRequest.
 * On createRequest + Hotel Selection Pending, retry Select Hotel.
 */
export async function searchAndReachMyBizHotelListing(
  page: Page,
  testInfo: TestInfo,
  searchAction: () => Promise<void>,
  options: {
    isHotelSelectionPending: () => Promise<boolean>;
    openSelectHotelWidget: () => Promise<void>;
    listingTimeoutMs?: number;
    maxAttempts?: number;
  }
): Promise<HotelPostSearchOutcome> {
  const listingTimeoutMs = options.listingTimeoutMs ?? T.page;
  const maxAttempts = options.maxAttempts ?? 2;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await dismissDuplicateRequestModalIfShown(page, T.probe);

    if (attempt > 1) {
      logger.info('[FUNNEL HOTEL] Listing not loaded — retry via Select Hotel (no full E2E rerun)');
      await options.openSelectHotelWidget();
      await dismissDuplicateRequestModalIfShown(page, T.probe);
    }

    await searchAction();

    try {
      const outcome = await waitForHotelListingOrNonAvailability(page, testInfo, listingTimeoutMs);
      if (outcome === 'non_availability') {
        logger.info(
          `[FUNNEL HOTEL] NON_AVAILABILITY_FLOW on attempt ${attempt}: createRequest + Accommodation details (no funnel listing). URL=${page.url()}`
        );
        await testInfo.attach('hotel-non-availability-flow', {
          body: Buffer.from(
            [
              'Outcome: NON_AVAILABILITY_FLOW',
              'Meaning: Search Accommodation did not redirect to /funnel/hotels/listing.',
              'UI: stayed on /createRequest with Accommodation summary (e.g. "Hotel in Delhi") + Proceed for review.',
              `URL: ${page.url()}`,
              'This is a valid org/flow path — not a test failure.',
            ].join('\n'),
            'utf8'
          ),
          contentType: 'text/plain',
        });
        const shot = await page.screenshot({ fullPage: true });
        await testInfo.attach('hotel-non-availability-screenshot', {
          body: shot,
          contentType: 'image/png',
        });
        testInfo.annotations.push({
          type: 'hotel-flow',
          description: 'NON_AVAILABILITY_FLOW — createRequest Accommodation card, skipped MyBiz listing',
        });
        return 'non_availability';
      }
      logger.info(`[FUNNEL HOTEL] MyBiz hotel listing OK on search attempt ${attempt}: ${page.url()}`);
      testInfo.annotations.push({
        type: 'hotel-flow',
        description: 'MYBIZ_LISTING — redirected to /funnel/hotels/listing',
      });
      return 'mybiz_listing';
    } catch (err) {
      const canRetry = attempt < maxAttempts && (await options.isHotelSelectionPending());
      if (canRetry) {
        logger.warn(
          `[FUNNEL HOTEL] Search attempt ${attempt} — still on createRequest (Hotel Selection Pending), will retry`
        );
        continue;
      }
      throw err;
    }
  }

  throw new Error('searchAndReachMyBizHotelListing: exhausted attempts without outcome');
}
