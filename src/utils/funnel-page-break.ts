/**
 * Funnel page-break fail-fast — ANY broken B2B/Q2T page (not listing-only).
 *
 * When UI shows hard error card (not shimmer), fail immediately with:
 *   layer=CB | UI | UNKNOWN
 *   step, Error Code, last failing API if any, URL
 *
 * Evidence: "Page cannot be loaded" + Error Code-… + GO BACK on
 * /funnel/flights/listing (INT) — same pattern on hotels listing/details/review.
 */

import { Page, Response } from '@playwright/test';
import logger from './logger';
import { T, PAUSE } from '../config/timeouts';

export type FunnelBreakLayer = 'CB' | 'UI' | 'UNKNOWN';

export type FunnelBreakStep =
  | 'flights/listing'
  | 'flights/review'
  | 'hotels/listing'
  | 'hotels/details'
  | 'hotels/review'
  | 'q2t/createRequest'
  | string;

export type ApiFailSnippet = {
  method: string;
  url: string;
  status: number;
  at: number;
};

export class FunnelPageBreakError extends Error {
  readonly kind = 'FUNNEL_PAGE_BREAK' as const;
  readonly layer: FunnelBreakLayer;
  readonly step: string;
  readonly uiDetail: string;
  readonly cbDetail: string;
  readonly url: string;

  constructor(opts: {
    layer: FunnelBreakLayer;
    step: string;
    uiDetail: string;
    cbDetail: string;
    url: string;
  }) {
    super(
      `[FUNNEL_PAGE_BREAK] layer=${opts.layer} step=${opts.step} | ` +
        `ui=${opts.uiDetail} | cb=${opts.cbDetail} | URL=${opts.url} | ` +
        `fail-fast — page already broken (not shimmer/loading)`
    );
    this.name = 'FunnelPageBreakError';
    this.layer = opts.layer;
    this.step = opts.step;
    this.uiDetail = opts.uiDetail;
    this.cbDetail = opts.cbDetail;
    this.url = opts.url;
  }
}

/** Track funnel/API ≥400 during a wait — used to classify CB vs UI. */
export class FunnelApiFailureTracker {
  readonly failures: ApiFailSnippet[] = [];
  private onResponse: ((res: Response) => void) | null = null;

  attach(page: Page): void {
    this.onResponse = (res: Response) => {
      const status = res.status();
      if (status < 400) {
        return;
      }
      const url = res.url();
      if (
        !url.includes('/api/v1/') &&
        !url.includes('/requisition/') &&
        !url.includes('/funnel/') &&
        !url.includes('corporate-api')
      ) {
        return;
      }
      // Skip static assets
      if (/\.(svg|png|jpg|css|js|woff2?)(\?|$)/i.test(url)) {
        return;
      }
      this.failures.push({
        method: res.request().method(),
        url: url.split('?')[0],
        status,
        at: Date.now(),
      });
      if (this.failures.length > 20) {
        this.failures.shift();
      }
    };
    page.on('response', this.onResponse);
  }

  detach(page: Page): void {
    if (this.onResponse) {
      page.off('response', this.onResponse);
      this.onResponse = null;
    }
  }

  latest(): ApiFailSnippet | null {
    return this.failures.length ? this.failures[this.failures.length - 1] : null;
  }

  format(): string {
    const last = this.latest();
    if (!last) {
      return 'no funnel/requisition HTTP≥400 captured during wait';
    }
    return `lastFail ${last.method} ${last.status} ${last.url}` +
      (this.failures.length > 1 ? ` (+${this.failures.length - 1} earlier)` : '');
  }
}

export function pageCannotBeLoaded(page: Page) {
  return page.getByText(/Page cannot be loaded/i).first();
}

export function technicalProblemText(page: Page) {
  return page.getByText(/systems are currently experiencing a technical problem/i).first();
}

export function errorCodeText(page: Page) {
  return page.getByText(/Error Code[-:\s]/i).first();
}

export function goBackButton(page: Page) {
  return page.getByRole('button', { name: /^GO BACK$/i }).first();
}

/** Something went wrong / try again patterns common on B2B fatal cards */
export function genericFatalHeadline(page: Page) {
  return page
    .getByText(/Page cannot be loaded|Something went wrong|Unable to load|technical problem/i)
    .first();
}

export async function isFunnelPageBreakVisible(page: Page): Promise<boolean> {
  if (await pageCannotBeLoaded(page).isVisible({ timeout: T.probeFast }).catch(() => false)) {
    return true;
  }
  if (await technicalProblemText(page).isVisible({ timeout: T.probeFast }).catch(() => false)) {
    return true;
  }
  if (
    (await goBackButton(page).isVisible({ timeout: T.probeFast }).catch(() => false)) &&
    (await errorCodeText(page).isVisible({ timeout: T.probeFast }).catch(() => false))
  ) {
    return true;
  }
  return false;
}

export async function readPageBreakUiDetail(page: Page): Promise<string> {
  const parts: string[] = [];
  const headline = pageCannotBeLoaded(page);
  if (await headline.isVisible({ timeout: T.probeFast }).catch(() => false)) {
    parts.push(((await headline.innerText().catch(() => '')) ?? '').trim());
  }
  const tech = technicalProblemText(page);
  if (await tech.isVisible({ timeout: T.probeFast }).catch(() => false)) {
    parts.push(((await tech.innerText().catch(() => '')) ?? '').trim().slice(0, 120));
  }
  const code = errorCodeText(page);
  if (await code.isVisible({ timeout: T.probeFast }).catch(() => false)) {
    parts.push(((await code.innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim());
  }
  if (parts.length) {
    return parts.join(' | ');
  }
  const body = ((await page.locator('body').innerText().catch(() => '')) ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
  return body || 'fatal error UI (no extractable text)';
}

function classifyLayer(api: FunnelApiFailureTracker | null, uiDetail: string): FunnelBreakLayer {
  const last = api?.latest();
  if (last && last.status >= 500) {
    return 'CB';
  }
  if (last && last.status >= 400) {
    return 'CB';
  }
  // B2B Shopfront "Page cannot be loaded" + Error Code is almost always CB/search failure
  // surfaced by UI — not a frontend layout bug (page did render the error card).
  if (/Page cannot be loaded|Error Code|technical problem/i.test(uiDetail)) {
    return 'CB';
  }
  return 'UNKNOWN';
}

/**
 * If page shows hard break UI, throw FunnelPageBreakError with CB vs UI classification.
 */
export async function assertNoFunnelPageBreak(
  page: Page,
  step: FunnelBreakStep,
  apiTracker: FunnelApiFailureTracker | null = null
): Promise<void> {
  if (!(await isFunnelPageBreakVisible(page))) {
    return;
  }
  const uiDetail = await readPageBreakUiDetail(page);
  const cbDetail = apiTracker?.format() ?? 'api tracker not attached';
  const layer = classifyLayer(apiTracker, uiDetail);
  logger.error(`[FUNNEL_PAGE_BREAK] ${step} layer=${layer} ui=${uiDetail} cb=${cbDetail}`);
  throw new FunnelPageBreakError({
    layer,
    step,
    uiDetail,
    cbDetail:
      layer === 'CB'
        ? `${cbDetail} — B2B/Corporate API failed or listing/review CB returned error; UI correctly showed fatal card`
        : `${cbDetail} — classify manually (UI rendered break without captured HTTP≥400)`,
    url: page.url(),
  });
}

/**
 * Wait until successVisible() OR fail-fast on page-break card.
 * Attaches API failure tracker for CB/UI report line.
 */
export async function waitForReadyOrFailPageBreak(
  page: Page,
  step: FunnelBreakStep,
  successVisible: () => Promise<boolean>,
  timeoutMs: number
): Promise<void> {
  const tracker = new FunnelApiFailureTracker();
  tracker.attach(page);
  const started = Date.now();
  const pollMs = PAUSE.short;

  try {
    while (Date.now() - started < timeoutMs) {
      await assertNoFunnelPageBreak(page, step, tracker);
      if (await successVisible()) {
        return;
      }
      await page.waitForTimeout(pollMs);
    }
    await assertNoFunnelPageBreak(page, step, tracker);
    throw new Error(
      `[FUNNEL_WAIT_TIMEOUT] step=${step} success UI not visible within ${timeoutMs}ms ` +
        `(no fatal page-break card). cb=${tracker.format()} | URL=${page.url()}`
    );
  } finally {
    tracker.detach(page);
  }
}

// --- Back-compat aliases used by listing helper ---
export const isListingFatalErrorVisible = isFunnelPageBreakVisible;
export const readListingFatalErrorDetail = readPageBreakUiDetail;
export const listingPageCannotBeLoaded = pageCannotBeLoaded;
export const listingTechnicalProblem = technicalProblemText;
export const listingErrorCodeText = errorCodeText;
export const listingGoBackButton = goBackButton;

export async function assertNoListingFatalError(
  page: Page,
  product: 'flights' | 'hotels'
): Promise<void> {
  await assertNoFunnelPageBreak(page, `${product}/listing`);
}

export async function waitForListingReadyOrFailFatal(
  page: Page,
  product: 'flights' | 'hotels',
  successVisible: () => Promise<boolean>,
  timeoutMs: number
): Promise<void> {
  await waitForReadyOrFailPageBreak(page, `${product}/listing`, successVisible, timeoutMs);
}
