/**
 * Personal Travel pay CTA → open payment surface → visible briefly → close.
 *
 * Lob DOM: COMPLETE BOOKING → often Review Addons (CONTINUE ANYWAY) → then
 * same-tab `/flightreview` payment or new tab / overlay.
 * B2B INT: PROCEED TO PAY → SAME_WINDOW_WITH_REFRESH or checkout overlay / popup.
 * Do not complete payment — peek only.
 */

import type { Locator, Page } from '@playwright/test';
import logger from './logger';
import { T, PAUSE } from '../config/timeouts';

export const PERSONAL_PAYMENT_PEEK_MS = 2000;

const PAYMENT_OR_REVIEW_URL =
  /pay|payment|checkout|flightreview|pg\.|razorpay|payu|billdesk|juspay|cardless|wallet/i;

async function dismissReviewAddonsIfShown(page: Page): Promise<void> {
  const continueAnyway = page
    .getByRole('button', { name: /^(CONTINUE ANYWAY|Continue Anyway)$/i })
    .first();
  if (await continueAnyway.isVisible({ timeout: T.probeLong }).catch(() => false)) {
    await continueAnyway.click();
    logger.info('[PERSONAL PAY] Clicked CONTINUE ANYWAY (Review Addons)');
    await page.waitForTimeout(PAUSE.short);
  }
}

async function peekAndClosePopup(payPage: Page, peekMs: number): Promise<void> {
  await payPage.waitForLoadState('domcontentloaded').catch(() => null);
  logger.info(`[PERSONAL PAY] Popup opened: ${payPage.url().slice(0, 180)}`);
  await payPage.waitForTimeout(peekMs);
  await payPage.close().catch(() => null);
  logger.info('[PERSONAL PAY] Closed payment popup');
}

async function peekAndGoBack(page: Page, peekMs: number, afterUrl: string): Promise<void> {
  await page.waitForLoadState('domcontentloaded').catch(() => null);
  logger.info(`[PERSONAL PAY] Same-tab payment page: ${afterUrl.slice(0, 180)}`);
  await page.waitForTimeout(peekMs);
  await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {
    logger.warn('[PERSONAL PAY] goBack failed after same-tab payment peek');
  });
  logger.info('[PERSONAL PAY] Closed same-tab payment (goBack)');
}

async function tryInPagePaymentOverlay(page: Page, peekMs: number): Promise<boolean> {
  const overlay = page
    .locator(
      [
        'iframe[src*="pay" i]',
        'iframe[src*="checkout" i]',
        'iframe[src*="razorpay" i]',
        '[class*="checkout" i]',
        '[class*="QuickCheckout" i]',
        '[id*="checkout" i]',
      ].join(', ')
    )
    .or(page.getByText(/card number|upi|net banking|pay now|payment options|select payment/i))
    .first();

  if (!(await overlay.isVisible({ timeout: T.probeLong }).catch(() => false))) {
    return false;
  }
  logger.info('[PERSONAL PAY] In-page payment UI visible');
  await page.waitForTimeout(peekMs);
  const closeBtn = page
    .getByRole('button', { name: /^(close|cancel|×|✕)$/i })
    .or(page.locator('[aria-label*="close" i], .close, [class*="closeBtn" i]'))
    .first();
  if (await closeBtn.isVisible({ timeout: T.probe }).catch(() => false)) {
    await closeBtn.click().catch(() => null);
    logger.info('[PERSONAL PAY] Dismissed payment overlay');
  } else {
    logger.info('[PERSONAL PAY] Peeked overlay — no close control (ending)');
  }
  return true;
}

/**
 * Click COMPLETE BOOKING / PROCEED TO PAY, show payment page ~2s, then close
 * (popup close / same-tab goBack / overlay dismiss).
 */
export async function clickPayCtaAndPeekPaymentPage(
  page: Page,
  cta: Locator,
  ctaLabel: string,
  peekMs = PERSONAL_PAYMENT_PEEK_MS
): Promise<void> {
  const context = page.context();
  const beforeUrl = page.url();
  const beforePages = new Set(context.pages());

  const popupPromise = context.waitForEvent('page', { timeout: T.page }).catch(() => null);

  await cta.scrollIntoViewIfNeeded();
  await cta.waitFor({ state: 'visible', timeout: T.page });
  await cta.click();
  logger.info(`[PERSONAL PAY] Clicked ${ctaLabel}`);

  // Lob: COMPLETE BOOKING often opens Review Addons first — dismiss, do not re-click CTA
  // (INT already navigates to payments.makemytrip.com; re-click races that nav).
  await dismissReviewAddonsIfShown(page);

  const deadline = Date.now() + T.page;
  while (Date.now() < deadline) {
    const extra = context.pages().find((p) => !beforePages.has(p) && p !== page);
    if (extra) {
      await peekAndClosePopup(extra, peekMs);
      return;
    }

    const href = page.url();
    // Navigated away from the CTA page (payment gateway / new flightreview step)
    if (href !== beforeUrl) {
      await peekAndGoBack(page, peekMs, href);
      return;
    }

    // Same URL but payment UI appeared
    if (await tryInPagePaymentOverlay(page, peekMs)) {
      return;
    }

    await dismissReviewAddonsIfShown(page);
    await page.waitForTimeout(PAUSE.tiny);
  }

  const popup = await popupPromise;
  if (popup) {
    await peekAndClosePopup(popup, peekMs);
    return;
  }

  // Last chance: already on flightreview — treat current page as payment surface if markers present
  if (PAYMENT_OR_REVIEW_URL.test(page.url())) {
    const payMarker = page
      .getByText(/payment|pay now|card|upi|complete payment|fare summary/i)
      .first();
    if (await payMarker.isVisible({ timeout: T.probe }).catch(() => false)) {
      logger.info(
        `[PERSONAL PAY] On payment/review URL without further nav — peek current page: ${page.url().slice(0, 120)}`
      );
      await page.waitForTimeout(peekMs);
      logger.info('[PERSONAL PAY] Peeked current payment/review page (no close — ending)');
      return;
    }
  }

  throw new Error(
    `[PERSONAL PAY] After "${ctaLabel}": no payment popup, redirect, or overlay. ` +
      `urlBefore=${beforeUrl.slice(0, 120)} urlAfter=${page.url().slice(0, 120)}`
  );
}
