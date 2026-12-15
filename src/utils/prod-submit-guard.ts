/**
 * Production safety — live Submit Request can create real bookings / deduct money.
 *
 * Layers (all must hold):
 * 1) Funnel specs stop after Proceed for review (+2s) when ENV/host is production
 * 2) assertProductionSubmitBlocked throws before any Submit click
 * 3) Network route aborts POST /requisition/submit on production
 */

import type { Page } from '@playwright/test';
import logger from './logger';

/** Host markers for quest2travel production (not .org staging/UAT). */
export const PROD_HOST_MARKERS = [
  'corporate.quest2travel.in',
  'corporate-api.quest2travel.in',
  '.quest2travel.in',
] as const;

const PROD_SUBMIT_BLOCKED = '[PROD_SUBMIT_BLOCKED]';

/** Settle after Proceed for review on production before ending the test. */
export const PROD_STOP_AFTER_PROCEED_MS = 2000;

export function isProductionEnvName(envName?: string | null): boolean {
  const e = (envName ?? process.env.ENV ?? '').trim().toLowerCase();
  return e === 'production' || e === 'prod';
}

export function urlLooksLikeProduction(...urls: Array<string | undefined | null>): boolean {
  const blob = urls.filter(Boolean).join(' ').toLowerCase();
  if (!blob) return false;
  return PROD_HOST_MARKERS.some((m) => blob.includes(m));
}

/**
 * True when dashboard/config ENV=production|prod OR any URL is *.quest2travel.in.
 * Prefer ENV from test configuration (dashboard Environment dropdown).
 */
export function isProductionEnvironment(pageUrl?: string): boolean {
  if (isProductionEnvName()) return true;
  return urlLooksLikeProduction(
    process.env.BASE_URL,
    process.env.API_BASE_URL,
    pageUrl
  );
}

export function buildProdSubmitBlockedMessage(step = 'Submit Request'): string {
  return (
    `${PROD_SUBMIT_BLOCKED} Refusing "${step}" on PRODUCTION. ` +
    `ENV=${process.env.ENV || '(unset)'} BASE_URL=${process.env.BASE_URL || '(unset)'}. ` +
    `Submit creates a live booking and can cause money loss. Use staging or UAT only.`
  );
}

/**
 * Hard fail before any Submit Request click / submit API.
 * Flights + hotels both go through create-request submit.
 */
export function assertProductionSubmitBlocked(step = 'Submit Request', pageUrl?: string): void {
  if (!isProductionEnvironment(pageUrl)) return;
  throw new Error(buildProdSubmitBlockedMessage(step));
}

/**
 * After Proceed for review on production: wait settleMs, then caller MUST return (no Submit).
 * Returns true when production stop applied — never continue to Submit.
 */
export async function stopAfterProceedForReviewOnProduction(
  page: Page,
  settleMs = PROD_STOP_AFTER_PROCEED_MS
): Promise<boolean> {
  // ENV from dashboard first, then host / page URL
  if (!isProductionEnvironment(page.url())) {
    return false;
  }
  logger.warn(
    `[PROD] SAFETY STOP — last automated step = Proceed for review. ` +
      `Waiting ${settleMs}ms then ending test. NO Submit Request. ` +
      `ENV=${process.env.ENV || '(unset)'} BASE_URL=${process.env.BASE_URL || '(unset)'} URL=${page.url()}`
  );
  await page.waitForTimeout(settleMs);
  logger.warn('[PROD] SAFETY STOP complete — automation halted (no further clicks/API submits)');
  return true;
}

/**
 * Network belt-and-suspenders: abort /requisition/submit on prod even if UI guard missed.
 * Safe to call multiple times per page (installs once).
 */
const pagesWithSubmitGuard = new WeakSet<Page>();

export async function installProdSubmitNetworkGuard(page: Page): Promise<void> {
  if (pagesWithSubmitGuard.has(page)) return;
  pagesWithSubmitGuard.add(page);

  await page.route('**/requisition/submit**', async (route) => {
    const reqUrl = route.request().url();
    // Always block when ENV=production OR page/request host is prod (.in)
    if (
      isProductionEnvName() ||
      isProductionEnvironment(page.url()) ||
      isProductionEnvironment(reqUrl)
    ) {
      logger.error(
        `${PROD_SUBMIT_BLOCKED} Network abort POST /requisition/submit — production safety. url=${reqUrl}`
      );
      await route.abort('blockedbyclient');
      throw new Error(
        `${PROD_SUBMIT_BLOCKED} Aborted network POST /requisition/submit on production. ` +
          `ENV=${process.env.ENV || '(unset)'} url=${reqUrl}`
      );
    }
    await route.continue();
  });
}

export function isProdSubmitBlockedError(error: unknown): boolean {
  return error instanceof Error && error.message.includes(PROD_SUBMIT_BLOCKED);
}
