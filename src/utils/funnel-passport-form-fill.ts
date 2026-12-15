/**
 * Q2T createRequest passport step — PassportDetails.js + InputBox sltId + SearchableSelect (react-select).
 * Prefilled API values kept when valid; fallback from funnel-test-data + q2t-passport-validation.
 */

import { Locator, Page } from '@playwright/test';
import { FUNNEL_INT_SANITY } from '../config/funnel-test-data';
import { waitForApi } from './api-waits';
import { API_ENDPOINTS } from '../config/constants';
import logger from './logger';
import {
  getQ2TPassportFallbackData,
  isFuturePassportDate,
  isValidPassportName,
  isValidPassportNumber,
  isValidQ2TPassportDate,
  resolvePassportCountry,
  resolvePassportDob,
  resolvePassportExpiry,
  resolvePassportIssueDate,
  resolvePassportText,
  type Q2TPassportFallback,
} from './q2t-passport-validation';
import { T, PAUSE } from '../config/timeouts';

export type Q2TPassportFillData = Q2TPassportFallback;

export type PassportFieldSnapshot = {
  passportNo: string;
  surname: string;
  title: string;
  givenName: string;
  dob: string;
  country: string;
  placeOfIssue: string;
  dateOfIssue: string;
  dateOfExpiry: string;
};

export type ResolvedPassportFields = PassportFieldSnapshot & {
  sources: Record<keyof PassportFieldSnapshot, 'prefilled' | 'fallback'>;
};

export function passportFormRoot(page: Page): Locator {
  return page.locator('div.passportDetails').first();
}

export async function isPassportStepVisible(page: Page): Promise<boolean> {
  return passportFormRoot(page)
    .locator('h2:has-text("Passport Details")')
    .isVisible({ timeout: T.probe })
    .catch(() => false);
}

export async function waitForPassportFormReady(page: Page, timeoutMs = T.element): Promise<Locator> {
  const root = passportFormRoot(page);
  await root.locator('h2:has-text("Passport Details")').waitFor({ state: 'visible', timeout: timeoutMs });
  await root.locator('#passport').waitFor({ state: 'visible', timeout: timeoutMs });
  return root;
}

/**
 * PassportDetails prefill lands after the form paints; snapshotting earlier reads all-empty and
 * the late prefill overwrites fallback values. Empty profiles fall through after timeout.
 */
async function waitForPassportPrefill(page: Page, root: Locator, timeoutMs = T.element): Promise<void> {
  const passportNo = root.locator('#passport');
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = ((await passportNo.inputValue().catch(() => '')) || '').trim();
    if (value) {
      await page.waitForTimeout(PAUSE.tiny);
      return;
    }
    await page.waitForTimeout(PAUSE.tiny);
  }
  logger.info('[CREATE REQUEST] Passport prefill not detected — using fallback data');
}

async function readInput(root: Locator, id: string): Promise<string> {
  return ((await root.locator(`#${id}`).inputValue().catch(() => '')) || '').trim();
}

async function readCountry(root: Locator): Promise<string> {
  const single = root.locator('.passportSelect .react-select__single-value').first();
  if (await single.isVisible({ timeout: T.probeFast }).catch(() => false)) {
    return ((await single.textContent()) ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
  }
  const placeholder = root.locator('.passportSelect .react-select__placeholder').first();
  if (await placeholder.isVisible({ timeout: T.probeFast }).catch(() => false)) {
    return '';
  }
  return '';
}

async function readGivenName(root: Locator): Promise<string> {
  const input = root.locator('.nameSelectInput input').first();
  return ((await input.inputValue().catch(() => '')) || '').trim();
}

async function readTitle(root: Locator): Promise<string> {
  const title = root.locator('.nameSelect .selectOutput').first();
  return ((await title.textContent()) ?? '').replace(/\s+/g, ' ').trim();
}

export async function readPassportFieldSnapshot(page: Page): Promise<PassportFieldSnapshot> {
  const root = passportFormRoot(page);
  return {
    passportNo: await readInput(root, 'passport'),
    surname: await readInput(root, 'surname'),
    title: await readTitle(root),
    givenName: await readGivenName(root),
    dob: await readInput(root, 'dob'),
    country: await readCountry(root),
    placeOfIssue: await readInput(root, 'placeOfIssue'),
    dateOfIssue: await readInput(root, 'dateOfIssue'),
    dateOfExpiry: await readInput(root, 'dateOfExpiry'),
  };
}

function logSnapshot(label: string, snapshot: PassportFieldSnapshot): void {
  logger.info(
    `[CREATE REQUEST] Passport ${label}: no=${snapshot.passportNo || '(empty)'} surname=${snapshot.surname || '(empty)'} title=${snapshot.title || '(empty)'} given=${snapshot.givenName || '(empty)'} dob=${snapshot.dob || '(empty)'} country=${snapshot.country || '(empty)'} place=${snapshot.placeOfIssue || '(empty)'} issue=${snapshot.dateOfIssue || '(empty)'} expiry=${snapshot.dateOfExpiry || '(empty)'}`
  );
}

export function resolvePassportFieldsFromSnapshot(
  snapshot: PassportFieldSnapshot,
  fallback: Q2TPassportFallback = getQ2TPassportFallbackData()
): ResolvedPassportFields {
  const sources = {} as ResolvedPassportFields['sources'];

  const pick = <K extends keyof PassportFieldSnapshot>(
    key: K,
    resolved: string,
    prefilled: string
  ): string => {
    sources[key] = prefilled.trim() && resolved === prefilled.trim() ? 'prefilled' : 'fallback';
    return resolved;
  };

  const passportNo = pick(
    'passportNo',
    resolvePassportText(snapshot.passportNo, fallback.passportNo, isValidPassportNumber),
    snapshot.passportNo
  );
  const surname = pick(
    'surname',
    resolvePassportText(snapshot.surname, fallback.surname, isValidPassportName),
    snapshot.surname
  );
  const title = pick(
    'title',
    snapshot.title.trim() || fallback.title,
    snapshot.title
  );
  const givenName = pick(
    'givenName',
    resolvePassportText(snapshot.givenName, fallback.givenName, isValidPassportName),
    snapshot.givenName
  );
  const dob = pick('dob', resolvePassportDob(snapshot.dob, fallback.dob), snapshot.dob);
  const country = pick(
    'country',
    resolvePassportCountry(snapshot.country, fallback.country),
    snapshot.country
  );
  const placeOfIssue = pick(
    'placeOfIssue',
    resolvePassportText(snapshot.placeOfIssue, fallback.placeOfIssue, isValidPassportName),
    snapshot.placeOfIssue
  );
  const dateOfIssue = pick(
    'dateOfIssue',
    resolvePassportIssueDate(snapshot.dateOfIssue, fallback.dateOfIssue),
    snapshot.dateOfIssue
  );
  const dateOfExpiry = pick(
    'dateOfExpiry',
    resolvePassportExpiry(snapshot.dateOfExpiry, fallback.dateOfExpiry, fallback.minExpiryDaysAhead),
    snapshot.dateOfExpiry
  );

  return {
    passportNo,
    surname,
    title,
    givenName,
    dob,
    country,
    placeOfIssue,
    dateOfIssue,
    dateOfExpiry,
    sources,
  };
}

async function fillTextInput(root: Locator, id: string, value: string): Promise<void> {
  const input = root.locator(`#${id}`);
  await input.scrollIntoViewIfNeeded();
  // Floating labels overlay inputs and intercept click(); fill() focuses without a pointer event
  await input.fill(value);
  await input.blur();
}

/** React controlled date inputs — pressSequentially triggers PassportDetails handleDobChange etc. */
async function fillDateInput(root: Locator, id: string, value: string): Promise<void> {
  if (!isValidQ2TPassportDate(value)) {
    throw new Error(`Invalid passport date for #${id}: ${value}`);
  }
  const input = root.locator(`#${id}`);
  const current = ((await input.inputValue().catch(() => '')) || '').trim();
  if (current === value) {
    return;
  }
  await input.scrollIntoViewIfNeeded();
  await input.click();
  await input.fill('');
  await input.pressSequentially(value, { delay: 25 });
  await input.blur();
}

async function fillTitle(root: Locator, title: string): Promise<void> {
  const current = await readTitle(root);
  if (current.trim()) {
    return;
  }
  await root.locator('.nameSelect .selectWrap').first().click();
  const option = root
    .locator('ul#AllRequests li')
    .filter({ hasText: new RegExp(title.replace('.', '\\.'), 'i') })
    .first();
  await option.click();
}

async function fillCountry(root: Locator, page: Page, country: string): Promise<void> {
  const control = root.locator('.passportSelect .react-select__control').first();
  await control.scrollIntoViewIfNeeded();
  await control.click();
  const comboInput = root.locator('.passportSelect input').first();
  await comboInput.fill(country);
  const option = page
    .locator('.react-select__menu .react-select__option')
    .filter({ hasText: new RegExp(country, 'i') })
    .first();
  await option.waitFor({ state: 'visible', timeout: T.element });
  await option.click();
}

async function applyResolvedPassportFields(
  page: Page,
  root: Locator,
  resolved: ResolvedPassportFields,
  before: PassportFieldSnapshot
): Promise<void> {
  if (resolved.passportNo !== before.passportNo) {
    await fillTextInput(root, 'passport', resolved.passportNo);
    logger.info(`[CREATE REQUEST] Passport no [${resolved.sources.passportNo}]: ${resolved.passportNo}`);
  }
  if (resolved.surname !== before.surname) {
    await fillTextInput(root, 'surname', resolved.surname);
    logger.info(`[CREATE REQUEST] Passport surname [${resolved.sources.surname}]: ${resolved.surname}`);
  }
  if (!before.title.trim()) {
    await fillTitle(root, resolved.title);
    logger.info(`[CREATE REQUEST] Passport title [${resolved.sources.title}]: ${resolved.title}`);
  }
  if (resolved.givenName !== before.givenName || !before.givenName.trim()) {
    const givenInput = root.locator('.nameSelectInput input').first();
    await givenInput.fill(resolved.givenName);
    await givenInput.blur();
    logger.info(`[CREATE REQUEST] Passport given [${resolved.sources.givenName}]: ${resolved.givenName}`);
  }

  // Dates: only re-type when missing/invalid — prefilled valid values already satisfy React state
  if (before.dob.trim() !== resolved.dob || !isValidQ2TPassportDate(before.dob)) {
    await fillDateInput(root, 'dob', resolved.dob);
    logger.info(`[CREATE REQUEST] Passport DOB [${resolved.sources.dob}]: ${resolved.dob}`);
  } else {
    logger.info(`[CREATE REQUEST] Passport DOB [prefilled]: ${resolved.dob}`);
  }

  if (!before.country.trim() || resolved.country.toUpperCase() !== before.country.toUpperCase()) {
    await fillCountry(root, page, resolved.country);
    logger.info(`[CREATE REQUEST] Passport country [${resolved.sources.country}]: ${resolved.country}`);
  }

  if (resolved.placeOfIssue !== before.placeOfIssue || !before.placeOfIssue.trim()) {
    await fillTextInput(root, 'placeOfIssue', resolved.placeOfIssue);
    logger.info(`[CREATE REQUEST] Passport place [${resolved.sources.placeOfIssue}]: ${resolved.placeOfIssue}`);
  }

  if (before.dateOfIssue.trim() !== resolved.dateOfIssue || !isValidQ2TPassportDate(before.dateOfIssue)) {
    await fillDateInput(root, 'dateOfIssue', resolved.dateOfIssue);
    logger.info(`[CREATE REQUEST] Passport issue [${resolved.sources.dateOfIssue}]: ${resolved.dateOfIssue}`);
  } else {
    logger.info(`[CREATE REQUEST] Passport issue [prefilled]: ${resolved.dateOfIssue}`);
  }

  if (
    before.dateOfExpiry.trim() !== resolved.dateOfExpiry ||
    !isValidQ2TPassportDate(before.dateOfExpiry)
  ) {
    await fillDateInput(root, 'dateOfExpiry', resolved.dateOfExpiry);
    logger.info(`[CREATE REQUEST] Passport expiry [${resolved.sources.dateOfExpiry}]: ${resolved.dateOfExpiry}`);
  } else {
    logger.info(`[CREATE REQUEST] Passport expiry [prefilled]: ${resolved.dateOfExpiry}`);
  }
}

async function assertPassportFormValid(page: Page): Promise<void> {
  const root = passportFormRoot(page);
  const snapshot = await readPassportFieldSnapshot(page);
  const missing: string[] = [];

  if (!isValidPassportNumber(snapshot.passportNo)) missing.push('passportNo');
  if (!snapshot.title.trim()) missing.push('title');
  if (!isValidPassportName(snapshot.givenName)) missing.push('givenName');
  if (!isValidQ2TPassportDate(snapshot.dob)) missing.push('dob');
  if (!snapshot.country.trim()) missing.push('country');
  if (!isValidPassportName(snapshot.placeOfIssue)) missing.push('placeOfIssue');
  if (!isValidQ2TPassportDate(snapshot.dateOfIssue)) missing.push('dateOfIssue');
  if (!isValidQ2TPassportDate(snapshot.dateOfExpiry)) missing.push('dateOfExpiry');
  if (
    isValidQ2TPassportDate(snapshot.dateOfExpiry) &&
    !isFuturePassportDate(snapshot.dateOfExpiry, FUNNEL_INT_SANITY.passport.minExpiryDaysAhead)
  ) {
    missing.push('dateOfExpiry-not-future');
  }

  // CRITICAL: do NOT call textContent() on absent error — Playwright waits full actionTimeout (~10s)
  const visibleError = root.locator('.fieldError:visible, .errorMsg:visible').first();
  const hasErr = await visibleError.isVisible({ timeout: T.probeFast }).catch(() => false);
  const errText = hasErr ? ((await visibleError.textContent().catch(() => '')) ?? '').trim() : '';

  if (missing.length > 0) {
    throw new Error(`Passport form incomplete: ${missing.join(', ')} — snapshot: ${JSON.stringify(snapshot)}`);
  }
  if (errText) {
    throw new Error(`Passport form validation visible: ${errText}`);
  }
}

/**
 * Ensure passport fields satisfy PassportDetails.validateForm.
 * Prefilled values kept when regex-valid; fallback test data for gaps.
 */
export async function ensurePassportFieldsReady(
  page: Page,
  data: Q2TPassportFillData = getQ2TPassportFallbackData()
): Promise<PassportFieldSnapshot> {
  const root = await waitForPassportFormReady(page);
  await waitForPassportPrefill(page, root);
  const before = await readPassportFieldSnapshot(page);
  logSnapshot('prefilled', before);

  const resolved = resolvePassportFieldsFromSnapshot(before, data);
  logger.info(
    `[CREATE REQUEST] Passport field sources: ${Object.entries(resolved.sources)
      .map(([k, v]) => `${k}=${v}`)
      .join(' ')}`
  );

  await applyResolvedPassportFields(page, root, resolved, before);

  const after = await readPassportFieldSnapshot(page);
  logSnapshot('ready', after);
  await assertPassportFormValid(page);
  return after;
}

export async function clickPassportSaveAndProceed(page: Page): Promise<boolean> {
  const root = passportFormRoot(page);
  const saveBtn = root
    .locator('button.createItnryBtn')
    .filter({ hasText: /SAVE AND PROCEED|VERIFY AND PROCEED/i })
    .first();

  if (!(await saveBtn.isVisible({ timeout: T.probeLong }).catch(() => false))) {
    return false;
  }

  const savePromise = waitForApi(page, API_ENDPOINTS.SAVE_PASSPORT_DETAILS, {
    method: 'POST',
    timeout: T.page,
  });

  await saveBtn.click();
  logger.info('[CREATE REQUEST] Clicked SAVE AND PROCEED on passport details');

  const saveResp = await savePromise;
  if (!saveResp) {
    // API may have completed before listener if valuesEqual path — check form gone
    const stillVisible = await root
      .locator('h2:has-text("Passport Details")')
      .isVisible({ timeout: T.probe })
      .catch(() => false);
    if (!stillVisible) {
      logger.info('[CREATE REQUEST] Passport form closed without captured save API — continuing');
      return true;
    }
    logger.warn('[CREATE REQUEST] savePassportDetails API not captured within timeout');
    return false;
  }

  if (saveResp.status() >= 400) {
    let errMsg = `savePassportDetails HTTP ${saveResp.status()}`;
    try {
      const body = await saveResp.json();
      errMsg = body?.errorDetails?.message || body?.message || errMsg;
    } catch {
      // ignore
    }
    logger.warn(`[CREATE REQUEST] savePassportDetails failed: ${errMsg}`);

    const modal = page.getByRole('button', { name: /update passport details/i });
    if (await modal.isVisible({ timeout: T.probe }).catch(() => false)) {
      await modal.click();
    }
    return false;
  }

  logger.info('[CREATE REQUEST] savePassportDetails OK');
  return true;
}

export async function completeQ2TPassportStepIfShown(
  page: Page,
  data: Q2TPassportFillData = getQ2TPassportFallbackData()
): Promise<boolean> {
  if (!(await isPassportStepVisible(page))) {
    logger.info('[CREATE REQUEST] Passport step not shown, continuing');
    return false;
  }

  await ensurePassportFieldsReady(page, data);

  let saved = await clickPassportSaveAndProceed(page);
  if (!saved) {
    const retryData = getQ2TPassportFallbackData();
    retryData.dateOfExpiry = resolvePassportExpiry('', '', retryData.minExpiryDaysAhead);
    await ensurePassportFieldsReady(page, retryData);
    saved = await clickPassportSaveAndProceed(page);
  }

  if (!saved) {
    throw new Error('Passport SAVE AND PROCEED failed — check prefilled data / expiry / backend response');
  }

  await page
    .locator('div.passportDetails h2:has-text("Passport Details")')
    .waitFor({ state: 'hidden', timeout: T.page })
    .catch(() => null);

  return true;
}
