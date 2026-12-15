/**
 * Q2T ConfirmationModal errors — Corp-Q2T-UI `.editAlertPop` + `.editAlertBD`
 * Messages from Corp-Q2T-CBackend `error-code.yml` (e.g. APP_1 approver details).
 *
 * Any blocking Oops/DISMISS popup must fail the test with step + source + message
 * so HTML report shows root cause (not a timeout).
 */

import { Page, TestInfo } from '@playwright/test';
import logger from './logger';
import { T, PAUSE } from '../config/timeouts';

/** Known CB keys → message (error-code.yml). Match is by message text when API body unavailable. */
export const Q2T_KNOWN_APP_ERRORS: ReadonlyArray<{
  code: string;
  httpCode: number;
  message: string;
  source: string;
  owner: string;
}> = [
  {
    code: 'APP_1',
    httpCode: 116,
    message: 'System has not received approver details. Please contact your admin.',
    source: 'Corp-Q2T-CBackend q2t-travelrequisition error-code.yml APP_1',
    owner: 'Org/admin: traveler approval matrix missing for this user',
  },
  {
    code: 'REQ_2',
    httpCode: 114,
    message: 'No approvers found',
    source: 'Corp-Q2T-CBackend error-code.yml REQ_2',
    owner: 'Org/admin: no approvers configured',
  },
  {
    code: 'REQ_3',
    httpCode: 115,
    message: 'Request already submitted',
    source: 'Corp-Q2T-CBackend error-code.yml REQ_3',
    owner: 'Requisition already submitted',
  },
  {
    code: 'REQ_4',
    httpCode: 121,
    message: 'Service data is empty',
    source: 'Corp-Q2T-CBackend error-code.yml REQ_4',
    owner: 'Add at least one service before proceed/submit',
  },
  {
    code: 'REQ_23',
    httpCode: 126,
    message: 'Please add travellers.',
    source: 'Corp-Q2T-CBackend error-code.yml REQ_23',
    owner: 'Traveller missing on request',
  },
];

export type Q2TAppErrorContext = {
  step: string;
  /** API that triggered popup if known */
  api?: string;
  apiStatus?: number | null;
};

export class Q2TAppBlockingError extends Error {
  readonly kind = 'Q2T_APP_ERROR' as const;
  readonly code: string;
  readonly uiMessage: string;
  readonly step: string;
  readonly source: string;
  readonly owner: string;
  readonly api?: string;
  readonly apiStatus?: number | null;
  readonly url: string;

  constructor(opts: {
    code: string;
    uiMessage: string;
    step: string;
    source: string;
    owner: string;
    url: string;
    api?: string;
    apiStatus?: number | null;
  }) {
    const apiBit =
      opts.api != null
        ? ` api=${opts.api}${opts.apiStatus != null ? ` HTTP ${opts.apiStatus}` : ''}`
        : '';
    super(
      `[Q2T_APP_ERROR] ${opts.code}: "${opts.uiMessage}" | step=${opts.step}${apiBit} | ` +
        `source=${opts.source} | fix=${opts.owner} | URL=${opts.url}`
    );
    this.name = 'Q2TAppBlockingError';
    this.code = opts.code;
    this.uiMessage = opts.uiMessage;
    this.step = opts.step;
    this.source = opts.source;
    this.owner = opts.owner;
    this.api = opts.api;
    this.apiStatus = opts.apiStatus;
    this.url = opts.url;
  }
}

export function q2tErrorModalLocator(page: Page) {
  return page.locator('.editAlertPop').filter({ hasText: /Oops|DISMISS|approver|error|not allowed|contact/i });
}

export async function readVisibleQ2TErrorModal(
  page: Page
): Promise<{ title: string; message: string } | null> {
  const modal = q2tErrorModalLocator(page).first();
  if (!(await modal.isVisible({ timeout: T.probe }).catch(() => false))) {
    // Backdrop alone sometimes present with content sibling
    const bd = page.locator('.editAlertBD');
    if (!(await bd.isVisible({ timeout: T.probeFast }).catch(() => false))) {
      return null;
    }
    const pop = page.locator('.editAlertPop').first();
    if (!(await pop.isVisible({ timeout: T.probe }).catch(() => false))) {
      return null;
    }
    const text = ((await pop.innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
    if (!text || text.length < 8) {
      return null;
    }
    return { title: /Oops/i.test(text) ? 'Oops!' : 'Error', message: text };
  }

  const text = ((await modal.innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  const titleMatch = text.match(/Oops!?/i);
  // Prefer description after Oops — strip DISMISS CTA
  let message = text
    .replace(/^.*?Oops!?\s*/i, '')
    .replace(/\s*DISMISS\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!message) {
    message = text;
  }
  return { title: titleMatch ? 'Oops!' : 'Error', message };
}

function matchKnownError(message: string) {
  const normalized = message.toLowerCase();
  for (const known of Q2T_KNOWN_APP_ERRORS) {
    if (normalized.includes(known.message.toLowerCase().slice(0, 40))) {
      return known;
    }
  }
  return null;
}

/**
 * If ConfirmationModal error is visible → throw Q2TAppBlockingError (report-ready).
 * Returns null if no blocking error.
 */
export async function assertNoQ2TAppError(
  page: Page,
  ctx: Q2TAppErrorContext,
  testInfo?: TestInfo
): Promise<void> {
  const visible = await readVisibleQ2TErrorModal(page);
  if (!visible) {
    return;
  }

  const known = matchKnownError(visible.message);
  const err = new Q2TAppBlockingError({
    code: known?.code ?? 'UNKNOWN_MODAL',
    uiMessage: known?.message ?? visible.message.slice(0, 240),
    step: ctx.step,
    source:
      known?.source ??
      'Corp-Q2T-UI ConfirmationModal (.editAlertPop) — CB error mapped to popup',
    owner:
      known?.owner ??
      'Check API response for errorDetails / contact Q2T admin for org config',
    url: page.url(),
    api: ctx.api,
    apiStatus: ctx.apiStatus,
  });

  logger.error(err.message);
  if (testInfo) {
    testInfo.annotations.push({
      type: 'q2t-app-error',
      description: err.message,
    });
    await testInfo.attach('q2t-app-error.txt', {
      body: err.message,
      contentType: 'text/plain',
    });
  }
  throw err;
}

/**
 * After an action: fail fast if Oops modal appears within timeoutMs.
 */
export async function waitAndFailOnQ2TAppError(
  page: Page,
  ctx: Q2TAppErrorContext,
  timeoutMs = T.element,
  testInfo?: TestInfo
): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const visible = await readVisibleQ2TErrorModal(page);
    if (visible) {
      await assertNoQ2TAppError(page, ctx, testInfo);
      return;
    }
    await page.waitForTimeout(PAUSE.short);
  }
}
