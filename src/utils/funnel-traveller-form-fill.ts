/**
 * B2B funnel traveller form fill — selectors from B2B-Shopfront PaxItem/FormField/RHFRadioButton/RHFDropdownDatePicker.
 * Validation rules from B2B-Flights-CBackend traveller-form fieldConfigs (paxWiseTravellerForm).
 */

import { Locator, Page } from '@playwright/test';
import { FUNNEL_INT_SANITY } from '../config/funnel-test-data';
import logger from './logger';
import { T } from '../config/timeouts';

export type TravellerFillData = typeof FUNNEL_INT_SANITY.traveller;

/** Field rules mirrored from B2B-Flights-CBackend test-data paxWiseTravellerForm.fieldConfigs */
export const B2B_TRAVELLER_FIELD_RULES = {
  GENDER: { required: true, options: ['MALE', 'FEMALE'] as const },
  DOB: { required: true, isoPattern: /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/ },
  PASSPORT_NUMBER: { required: true, maxLength: 20 },
  NATIONALITY: { required: true },
  PASSPORT_ISSUING_COUNTRY: { required: true },
  PASSPORT_DATE_OF_EXPIRY: { required: true, isoPattern: /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/ },
  MOBILE_NUMBER: { required: true, pattern: /^[0-9]{10}$/ },
  EMAIL: { required: true, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
} as const;

export function travellerFormRoot(page: Page): Locator {
  return page.locator('.pax-details-sub--form').first();
}

/** Fast pax select — no API wait; review page already loaded */
export async function selectFirstSavedTraveller(page: Page, paxLabel: Locator, paxList: Locator): Promise<void> {
  await paxList.waitFor({ state: 'visible', timeout: T.element });
  await paxLabel.waitFor({ state: 'visible', timeout: T.probeLong });
  const name = ((await paxLabel.textContent()) ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  await paxLabel.click();
  logger.info(`[FUNNEL REVIEW] Selected pax: ${name || 'first saved traveller'}`);
  await travellerFormRoot(page).waitFor({ state: 'visible', timeout: T.element });
}

/**
 * Prefer a saved pax whose label matches pattern (e.g. /Test\s+Test/i on production).
 * Returns true when a matching label was clicked.
 */
export async function selectSavedTravellerByNamePattern(
  page: Page,
  paxLabels: Locator,
  paxList: Locator,
  namePattern: RegExp
): Promise<boolean> {
  await paxList.waitFor({ state: 'visible', timeout: T.element });
  const count = await paxLabels.count();
  for (let i = 0; i < count; i++) {
    const label = paxLabels.nth(i);
    if (!(await label.isVisible().catch(() => false))) continue;
    const name = ((await label.textContent()) ?? '').replace(/\s+/g, ' ').trim();
    if (!namePattern.test(name)) continue;
    await label.click();
    logger.info(`[FUNNEL REVIEW] Selected pax by name pattern: ${name.slice(0, 80)}`);
    await travellerFormRoot(page).waitFor({ state: 'visible', timeout: T.element });
    return true;
  }
  logger.warn(`[FUNNEL REVIEW] No saved pax matched ${namePattern} — caller should fall back`);
  return false;
}

/**
 * Fill First / Last name when editable (production: Test / Test).
 * Skips when fields missing or disabled (saved pax often prefilled read-only).
 */
export async function fillTravellerFirstLastNameIfShown(
  page: Page,
  firstName: string,
  lastName: string
): Promise<void> {
  const form = travellerFormRoot(page);
  if (!(await form.isVisible({ timeout: T.probe }).catch(() => false))) {
    return;
  }

  const first = form
    .getByRole('textbox', { name: /^(first\s*name|given\s*name)$/i })
    .or(form.locator('input[name*="FIRST_NAME" i], input[id*="FIRST_NAME" i]'))
    .first();
  const last = form
    .getByRole('textbox', { name: /^(last\s*name|surname)$/i })
    .or(form.locator('input[name*="LAST_NAME" i], input[id*="LAST_NAME" i]'))
    .first();

  for (const [input, value, label] of [
    [first, firstName, 'First name'],
    [last, lastName, 'Last name'],
  ] as const) {
    if (!(await input.isVisible({ timeout: T.probe }).catch(() => false))) continue;
    if (await input.isDisabled().catch(() => true)) continue;
    const current = (await input.inputValue().catch(() => '')).trim();
    if (current === value) continue;
    await input.fill(value);
    logger.info(`[FUNNEL REVIEW] ${label}: ${value}`);
  }
}

async function pickDatePart(picker: Locator, partIndex: 0 | 1 | 2, value: string): Promise<void> {
  const part = picker.locator('.formDrpFld .makeRelative').nth(partIndex);
  await part.click();
  const option = part
    .locator('ul.dropdownOptions li')
    .filter({ hasText: new RegExp(`^${value}$`, 'i') })
    .first();
  await option.waitFor({ state: 'visible', timeout: T.probeLong });
  await option.click();
}

async function fillDropdownDatePicker(
  form: Locator,
  labelPattern: RegExp,
  parts: { day: string; month: string; year: string },
  logLabel: string
): Promise<void> {
  const picker = form.locator('label.rhf-date-dropdown').filter({ hasText: labelPattern }).first();
  if (!(await picker.isVisible({ timeout: T.probe }).catch(() => false))) {
    return;
  }

  const day = parts.day.padStart(2, '0');
  await pickDatePart(picker, 0, day);
  await pickDatePart(picker, 1, parts.month);
  await pickDatePart(picker, 2, parts.year);
  logger.info(`[FUNNEL REVIEW] Set ${logLabel}: ${day}-${parts.month}-${parts.year}`);
}

async function fieldLooksEmpty(current: string, placeholders: string[]): Promise<boolean> {
  const v = current.trim();
  if (!v) return true;
  return placeholders.some((p) => v.toLowerCase() === p.toLowerCase());
}

async function fillSearchableSelect(form: Locator, page: Page, labelPattern: RegExp, value: string): Promise<void> {
  const input = form
    .getByRole('textbox', { name: labelPattern })
    .or(form.getByRole('combobox', { name: labelPattern }))
    .first();
  if (!(await input.isVisible({ timeout: T.probe }).catch(() => false))) {
    const label = form.locator('label').filter({ hasText: labelPattern }).first();
    if (await label.isVisible({ timeout: T.probeFast }).catch(() => false)) {
      const forId = await label.getAttribute('for');
      if (forId) {
        const linked = form.locator(`#${forId}, [name="${forId}"]`).first();
        if (await linked.isVisible({ timeout: T.probeFast }).catch(() => false)) {
          await pickSearchableSelectOption(page, linked, value, labelPattern.source);
          return;
        }
      }
    }
    logger.info(`[FUNNEL REVIEW] Searchable select not found (${labelPattern.source}) — skip`);
    return;
  }

  const current = (await input.inputValue().catch(() => '')).trim();
  if (!(await fieldLooksEmpty(current, ['Nationality', 'Select']))) {
    return;
  }

  await pickSearchableSelectOption(page, input, value, labelPattern.source);
}

async function pickSearchableSelectOption(
  page: Page,
  input: Locator,
  value: string,
  logLabel: string
): Promise<void> {
  await input.click();
  await input.fill(value);
  const option = page
    .locator(
      'ul.dropdownOptions li:visible, ul.autoComWrap li:visible, .user-suggestion-option:visible, [role="option"]:visible, ul.list li:visible'
    )
    .filter({ hasText: new RegExp(`^${value}$`, 'i') })
    .first();
  const optionLoose = page
    .locator(
      'ul.dropdownOptions li:visible, ul.autoComWrap li:visible, .user-suggestion-option:visible, [role="option"]:visible, ul.list li:visible'
    )
    .filter({ hasText: new RegExp(value, 'i') })
    .first();
  if (await option.isVisible({ timeout: T.probeLong }).catch(() => false)) {
    await option.click();
    logger.info(`[FUNNEL REVIEW] Selected ${logLabel}: ${value}`);
    return;
  }
  if (await optionLoose.isVisible({ timeout: T.probe }).catch(() => false)) {
    await optionLoose.click();
    logger.info(`[FUNNEL REVIEW] Selected ${logLabel} (loose match): ${value}`);
    return;
  }
  await input.press('ArrowDown');
  await input.press('Enter');
  logger.info(`[FUNNEL REVIEW] Selected ${logLabel} via keyboard: ${value}`);
}

/**
 * Fill INT traveller expanded form (gender, DOB, passport) — scoped to .pax-details-sub--form only.
 */
export async function fillB2BTravellerExpandedForm(
  page: Page,
  data: TravellerFillData = FUNNEL_INT_SANITY.traveller
): Promise<void> {
  const form = travellerFormRoot(page);
  if (!(await form.isVisible({ timeout: T.probeLong }).catch(() => false))) {
    logger.info('[FUNNEL REVIEW] No expanded traveller form — skip field fill');
    return;
  }

  const genderBtn = form.locator('label.rhf-radio-button').filter({
    hasText: new RegExp(`^${data.gender}$`, 'i'),
  });
  const genderInput = genderBtn.locator('input[type="radio"]');
  if (!(await genderInput.isChecked().catch(() => false))) {
    await genderBtn.click();
    logger.info(`[FUNNEL REVIEW] Gender: ${data.gender}`);
  }

  const nationality = data.nationality ?? data.passportCountry ?? 'India';
  await fillSearchableSelect(form, page, /^nationality$/i, nationality);

  await fillDropdownDatePicker(form, /date of birth/i, data.dob, 'DOB');

  const passportInput = form.getByRole('textbox', { name: /^passport no/i }).first();
  if (await passportInput.isVisible({ timeout: T.probe }).catch(() => false)) {
    const current = (await passportInput.inputValue().catch(() => '')).trim();
    if (!current) {
      await passportInput.fill(data.passportNo);
      logger.info(`[FUNNEL REVIEW] Passport No: ${data.passportNo}`);
    }
  }

  await fillSearchableSelect(form, page, /^passport issuing country$/i, data.passportCountry);
  await fillDropdownDatePicker(form, /passport.*expir/i, data.passportExpiry, 'Passport expiry');

  const mobile = form.getByRole('textbox', { name: /^mobile no/i }).first();
  if (await mobile.isVisible({ timeout: T.probe }).catch(() => false)) {
    if (!(await mobile.inputValue().catch(() => '')).trim()) {
      await mobile.fill(data.mobile);
    }
  }
}

export async function hasTravellerValidationErrors(page: Page): Promise<boolean> {
  const form = travellerFormRoot(page);
  if (!(await form.isVisible({ timeout: T.probeFast }).catch(() => false))) {
    return false;
  }
  return form.getByText(/this field is required/i).first().isVisible({ timeout: T.probeFast }).catch(() => false);
}
