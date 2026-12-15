/**
 * Q2T passport field rules — Corp-Q2T-UI PassportDetails.validateForm + date.utils + requisition.constants
 */

import { FUNNEL_INT_SANITY } from '../config/funnel-test-data';

/** requisition.constants.js — DOB_REGEX */
export const Q2T_PASSPORT_DOB_REGEX = /^(0[1-9]|[12]\d|3[01])\/(0[1-9]|1[0-2])\/\d{4}$/;

/** Mirrors date.utils.js isDateFormatValid */
export function isCalendarValidDdMmYyyy(value: string): boolean {
  if (!/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(value.trim())) {
    return false;
  }
  const parts = value.trim().split('/');
  const day = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  const year = parseInt(parts[2], 10);
  if (year < 1000 || year > 3000 || month === 0 || month > 12) {
    return false;
  }
  const monthLength = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year % 400 === 0 || (year % 100 !== 0 && year % 4 === 0)) {
    monthLength[1] = 29;
  }
  return day > 0 && day <= monthLength[month - 1];
}

export function isValidQ2TPassportDate(value: string): boolean {
  const v = value.trim();
  return Q2T_PASSPORT_DOB_REGEX.test(v) && isCalendarValidDdMmYyyy(v);
}

export function parseDdMmYyyy(value: string): Date | null {
  if (!isValidQ2TPassportDate(value)) {
    return null;
  }
  const [day, month, year] = value.split('/').map((p) => parseInt(p, 10));
  return new Date(year, month - 1, day);
}

export function formatDdMmYyyy(date: Date): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${date.getFullYear()}`;
}

export function isFuturePassportDate(value: string, minDaysAhead = 1): boolean {
  const parsed = parseDdMmYyyy(value);
  if (!parsed) {
    return false;
  }
  const min = new Date();
  min.setHours(0, 0, 0, 0);
  min.setDate(min.getDate() + minDaysAhead);
  return parsed.getTime() >= min.getTime();
}

export function isPastOrTodayPassportDate(value: string): boolean {
  const parsed = parseDdMmYyyy(value);
  if (!parsed) {
    return false;
  }
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  return parsed.getTime() <= today.getTime();
}

export function futureExpiryDdMmYyyy(
  yearsAhead = FUNNEL_INT_SANITY.passport.expiryYearsAhead
): string {
  const date = new Date();
  date.setFullYear(date.getFullYear() + yearsAhead);
  return formatDdMmYyyy(date);
}

export function isValidPassportNumber(value: string): boolean {
  return /^[A-Z0-9]+$/i.test(value.trim()) && value.trim().length > 0;
}

export function isValidPassportName(value: string): boolean {
  return /^[A-Z ]+$/i.test(value.trim()) && value.trim().length > 0;
}

export type Q2TPassportFallback = typeof FUNNEL_INT_SANITY.passport;

export function getQ2TPassportFallbackData(): Q2TPassportFallback {
  return {
    ...FUNNEL_INT_SANITY.passport,
    dateOfExpiry: futureExpiryDdMmYyyy(FUNNEL_INT_SANITY.passport.expiryYearsAhead),
  };
}

/** Use prefilled when valid; otherwise fallback test data */
export function resolvePassportText(
  prefilled: string,
  fallback: string,
  validator: (v: string) => boolean
): string {
  const p = prefilled.trim();
  if (p && validator(p)) {
    return p;
  }
  return fallback;
}

export function resolvePassportDob(prefilled: string, fallback: string): string {
  const p = prefilled.trim();
  if (p && isValidQ2TPassportDate(p)) {
    return p;
  }
  return isValidQ2TPassportDate(fallback) ? fallback : '15/01/1990';
}

export function resolvePassportIssueDate(prefilled: string, fallback: string): string {
  const p = prefilled.trim();
  if (p && isValidQ2TPassportDate(p) && isPastOrTodayPassportDate(p)) {
    return p;
  }
  const fb = isValidQ2TPassportDate(fallback) ? fallback : '12/12/2010';
  return fb;
}

export function resolvePassportExpiry(
  prefilled: string,
  fallback: string,
  minDaysAhead = FUNNEL_INT_SANITY.passport.minExpiryDaysAhead
): string {
  const p = prefilled.trim();
  if (p && isValidQ2TPassportDate(p) && isFuturePassportDate(p, minDaysAhead)) {
    return p;
  }
  const fb = fallback.trim();
  if (fb && isValidQ2TPassportDate(fb) && isFuturePassportDate(fb, minDaysAhead)) {
    return fb;
  }
  return futureExpiryDdMmYyyy();
}

export function resolvePassportCountry(prefilled: string, fallback: string): string {
  const p = prefilled.trim();
  if (p && !/^select/i.test(p)) {
    return p;
  }
  return fallback;
}
