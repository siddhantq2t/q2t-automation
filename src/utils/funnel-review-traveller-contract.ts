/**
 * MyBiz INT review traveller contract (soft-fail inside INT Sanity).
 *
 * If prefilled → must be non-editable:
 *   Email, First & Middle Name, Last Name, Country Code, GST Number, Company Name
 *   (scoped to traveller / billing — not booking-contact section)
 *
 * Always editable — "Booking details will be sent to":
 *   Country Code, Mobile No, Email
 */

import { Locator, Page } from '@playwright/test';
import { travellerFormRoot } from './funnel-traveller-form-fill';
import logger from './logger';
import { T } from '../config/timeouts';

export type ReviewContractResult = { passed: boolean; failures: string[] };

function bookingDetailsSection(page: Page): Locator {
  return page
    .locator('div, section, form, article, li')
    .filter({ hasText: /booking details will be sent to/i })
    .filter({ has: page.getByRole('textbox', { name: /^mobile no|^mobile number$/i }) })
    .last();
}

async function resolveControl(scope: Locator, label: RegExp): Promise<Locator | null> {
  const candidates: Locator[] = [
    scope.getByRole('textbox', { name: label }).first(),
    scope.getByRole('combobox', { name: label }).first(),
    scope.getByRole('button', { name: label }).first(),
    scope
      .locator('label')
      .filter({ hasText: label })
      .locator(
        'xpath=following::input[not(@type="hidden")][1] | following::*[@role="textbox"][1] | following::*[@role="combobox"][1]'
      )
      .first(),
  ];

  for (const c of candidates) {
    if (await c.isVisible({ timeout: T.probe }).catch(() => false)) {
      return c;
    }
  }
  return null;
}

/** Country Code dropdowns render after the rest of the form; their grid slot is an empty div until then. */
async function waitForCountryCodeDropdown(scope: Locator, inputName: string): Promise<void> {
  const ready = await scope
    .locator(`input[name="${inputName}"]`)
    .first()
    .waitFor({ state: 'visible', timeout: T.element })
    .then(() => true)
    .catch(() => false);
  if (!ready) {
    logger.info(`[REVIEW CONTRACT] Country Code dropdown (${inputName}) not rendered after 10s`);
  }
}

async function readControlValue(control: Locator): Promise<string> {
  const fromInput = ((await control.inputValue().catch(() => '')) ?? '').trim();
  if (fromInput) return fromInput;
  const text = ((await control.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim();
  // Ignore pure labels like "Country Code"
  if (/^(email|first|last|country|gst|company|mobile)/i.test(text) && text.length < 24) {
    return '';
  }
  return text;
}

async function isControlNonEditable(control: Locator): Promise<boolean> {
  if (await control.isDisabled().catch(() => false)) return true;
  const readonly = await control.getAttribute('readonly').catch(() => null);
  if (readonly !== null) return true;
  if ((await control.getAttribute('aria-disabled').catch(() => null)) === 'true') return true;
  if ((await control.getAttribute('aria-readonly').catch(() => null)) === 'true') return true;

  const locked = await control
    .evaluate((el) => {
      const node = el as HTMLElement;
      const style = window.getComputedStyle(node);
      if (style.pointerEvents === 'none') return true;
      if (node.classList.contains('disabled') || /disabled|readonly|locked/i.test(node.className)) {
        return true;
      }
      const parent = node.closest('[aria-disabled="true"], [disabled], .disabled, .readonly');
      return !!parent;
    })
    .catch(() => false);

  return locked;
}

async function assertPrefilledDisabled(
  scope: Locator,
  id: string,
  name: string,
  label: RegExp,
  failures: string[]
): Promise<void> {
  const control = await resolveControl(scope, label);
  if (!control) {
    logger.info(`[REVIEW CONTRACT] SKIP ${id}: ${name} — control not found`);
    return;
  }
  const value = await readControlValue(control);
  if (!value) {
    logger.info(`[REVIEW CONTRACT] SKIP ${id}: ${name} — empty (not prefilled)`);
    return;
  }
  const locked = await isControlNonEditable(control);
  if (!locked) {
    const msg = `${id}: ${name} — prefilled ("${value.slice(0, 40)}") but editable`;
    failures.push(msg);
    logger.warn(`[REVIEW CONTRACT] SOFT FAIL: ${msg}`);
    return;
  }
  logger.info(`[REVIEW CONTRACT] PASS ${id}: ${name} prefilled + non-editable`);
}

async function assertAlwaysEditable(
  scope: Locator,
  id: string,
  name: string,
  label: RegExp,
  failures: string[]
): Promise<void> {
  const control = await resolveControl(scope, label);
  if (!control) {
    const msg = `${id}: ${name} — control not found in Booking details section`;
    failures.push(msg);
    logger.warn(`[REVIEW CONTRACT] SOFT FAIL: ${msg}`);
    return;
  }
  const locked = await isControlNonEditable(control);
  if (locked) {
    const msg = `${id}: ${name} — should be editable in Booking details but is locked`;
    failures.push(msg);
    logger.warn(`[REVIEW CONTRACT] SOFT FAIL: ${msg}`);
    return;
  }
  logger.info(`[REVIEW CONTRACT] PASS ${id}: ${name} editable`);
}

/**
 * Run review traveller sticky-form contract. Does not throw — returns failures for soft-fail.
 */
export async function runReviewTravellerContractChecks(page: Page): Promise<ReviewContractResult> {
  const failures: string[] = [];
  const paxForm = travellerFormRoot(page);
  const formVisible = await paxForm.isVisible({ timeout: T.probeSlow }).catch(() => false);
  if (!formVisible) {
    failures.push(
      'TC_FUNNEL_INT_REVIEW_000: Traveller expanded form (.pax-details-sub--form) not visible'
    );
    return { passed: false, failures };
  }

  // Prefilled → disabled (traveller panel)
  await assertPrefilledDisabled(
    paxForm,
    'TC_FUNNEL_INT_REVIEW_001',
    'Email (traveller)',
    /^email$/i,
    failures
  );
  await assertPrefilledDisabled(
    paxForm,
    'TC_FUNNEL_INT_REVIEW_002',
    'First & Middle Name',
    /first\s*(&|and)?\s*middle\s*name|^first\s*name|^given\s*name/i,
    failures
  );
  await assertPrefilledDisabled(
    paxForm,
    'TC_FUNNEL_INT_REVIEW_003',
    'Last Name',
    /^last\s*name$|^surname$/i,
    failures
  );
  await waitForCountryCodeDropdown(paxForm, 'travellerDetails.ADULT.0.rowFields.MOBILE_COUNTRY_CODE');
  await assertPrefilledDisabled(
    paxForm,
    'TC_FUNNEL_INT_REVIEW_004',
    'Country Code (traveller)',
    /^country\s*code$/i,
    failures
  );

  // GST / Company — often outside pax form; page scope excluding booking section
  const pageScope = page.locator('body');
  await assertPrefilledDisabled(
    pageScope,
    'TC_FUNNEL_INT_REVIEW_005',
    'GST Number',
    /^gst\s*number$/i,
    failures
  );
  await assertPrefilledDisabled(
    pageScope,
    'TC_FUNNEL_INT_REVIEW_006',
    'Company Name',
    /^company\s*name$/i,
    failures
  );

  const booking = bookingDetailsSection(page);
  if (!(await booking.isVisible({ timeout: T.probeLong }).catch(() => false))) {
    failures.push(
      'TC_FUNNEL_INT_REVIEW_010: "Booking details will be sent to" section not found'
    );
  } else {
    await waitForCountryCodeDropdown(booking, 'contactDetails.rowFields.COUNTRY_NAME');
    await assertAlwaysEditable(
      booking,
      'TC_FUNNEL_INT_REVIEW_011',
      'Booking Country Code',
      /^country\s*code$/i,
      failures
    );
    await assertAlwaysEditable(
      booking,
      'TC_FUNNEL_INT_REVIEW_012',
      'Booking Mobile No',
      /^mobile\s*no|^mobile\s*number$/i,
      failures
    );
    await assertAlwaysEditable(
      booking,
      'TC_FUNNEL_INT_REVIEW_013',
      'Booking Email',
      /^email$/i,
      failures
    );
  }

  return { passed: failures.length === 0, failures };
}
