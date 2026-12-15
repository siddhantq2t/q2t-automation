/**
 * Drive Create Request form from GET /requisition/travelInfo (Corp-Q2T-CBackend).
 * UI labels vary by org/user — never hardcode names like "MySelf" display text.
 */

import {
  BEFieldInfoModel,
  BETravelFieldEditInfo,
  TravelInfoResponse,
} from '../models/requisition.models';

export type TravelInfoPayload = NonNullable<TravelInfoResponse['data']>['travelInfo'];

/** Format API requisitionFor option → expected UI label (CreateRequest formatBookingOptions) */
export function formatBookingForUiLabel(
  option: BEFieldInfoModel,
  selfDisplayName?: string
): string {
  const name = (option.name || option.label || '').trim();
  if (name.toLowerCase() === 'myself' && selfDisplayName) {
    return `${selfDisplayName} (Self)`;
  }
  return name;
}

const PLACEHOLDER_BOOKING_PATTERN = /^---\s*select\s*---$/i;

/** Swiggy/some orgs send a non-employee placeholder as first/default requisitionFor option */
export function isPlaceholderBookingLabel(label: string): boolean {
  const text = label.trim();
  return !text || PLACEHOLDER_BOOKING_PATTERN.test(text) || /^select$/i.test(text);
}

export function isPlaceholderBookingOption(option: BEFieldInfoModel | undefined): boolean {
  if (!option) {
    return true;
  }
  const name = (option.name || option.label || '').trim();
  const key = String(option.key ?? option.id ?? option.value ?? '').trim();
  if (PLACEHOLDER_BOOKING_PATTERN.test(name) || /^select$/i.test(name)) {
    return true;
  }
  if (!key && !name) {
    return true;
  }
  return false;
}

export function pickDefaultRequisitionFor(
  options: BEFieldInfoModel[] | undefined
): BEFieldInfoModel | undefined {
  if (!options?.length) {
    return undefined;
  }
  const valid = options.filter((o) => !isPlaceholderBookingOption(o));
  if (!valid.length) {
    return undefined;
  }
  const withDefault = valid.find((o) => o.isDefault);
  if (withDefault) {
    return withDefault;
  }
  const selfOption = valid.find(
    (o) =>
      String(o.key ?? o.value ?? '').toUpperCase() === 'M' ||
      (o.name || '').toLowerCase() === 'myself'
  );
  return selfOption ?? valid[0];
}

export function pickDefaultTripType(
  options: BEFieldInfoModel[] | undefined
): BEFieldInfoModel | undefined {
  if (!options?.length) {
    return undefined;
  }
  return options.find((o) => o.isDefault) ?? options[0];
}

export function resolveTravelType(
  travelInfo: TravelInfoPayload,
  prefer: 'D' | 'I'
): 'D' | 'I' | null {
  const geo = travelInfo.travelGeography ?? [];
  if (prefer === 'I' && geo.includes('I')) {
    return 'I';
  }
  if (prefer === 'D' && geo.includes('D')) {
    return 'D';
  }
  return (geo[0] as 'D' | 'I') ?? null;
}

export function isFieldEditable(
  fieldsEditInfo: BETravelFieldEditInfo | undefined,
  field: keyof BETravelFieldEditInfo
): boolean {
  if (!fieldsEditInfo || fieldsEditInfo[field] === undefined) {
    return true;
  }
  return Boolean(fieldsEditInfo[field]);
}

export function buildTravelFormPlan(
  travelInfo: TravelInfoPayload,
  options: { preferInternational?: boolean } = {}
): {
  travelType: 'D' | 'I' | null;
  bookingFor: BEFieldInfoModel | undefined;
  tripType: BEFieldInfoModel | undefined;
  skipTravelType: boolean;
  skipBookingFor: boolean;
  skipTripType: boolean;
  /** Corp-Q2T-UI CreateRequest.js: DateSelect when travelInfo.isTripWithRange === true */
  requiresTripDates: boolean;
  skipDates: boolean;
  notes: string[];
} {
  const notes: string[] = [];
  const prefer = options.preferInternational ? 'I' : 'D';
  const travelType = resolveTravelType(travelInfo, prefer);

  const skipTravelType = !isFieldEditable(travelInfo.fieldsEditInfo, 'travelType');
  const skipBookingFor = !isFieldEditable(travelInfo.fieldsEditInfo, 'bookingFor');
  const skipTripType = !isFieldEditable(travelInfo.fieldsEditInfo, 'tripType');
  const dateRangeEditable = isFieldEditable(travelInfo.fieldsEditInfo, 'dateRange');
  /** CreateRequest.js renders DateSelect only when isTripWithRange (from travelInfo API) */
  const requiresTripDates = travelInfo.isTripWithRange === true && dateRangeEditable;
  const skipDates = !requiresTripDates;

  const bookingFor = pickDefaultRequisitionFor(travelInfo.requisitionFor);
  let tripType: BEFieldInfoModel | undefined;
  if (travelInfo.tripTypeRequired && bookingFor?.showTripType) {
    tripType = pickDefaultTripType(travelInfo.tripTypes);
  }

  if (skipTravelType) {
    notes.push('travelType locked by backend (fieldsEditInfo) — use UI as-is');
  }
  if (skipBookingFor) {
    notes.push('bookingFor locked by backend — use pre-filled value');
  }
  if (skipDates) {
    if (travelInfo.isTripWithRange === false) {
      notes.push('isTripWithRange=false — DateSelect not rendered; dates at flight widget');
    } else {
      notes.push('dateRange locked by backend — skip date picker');
    }
  } else {
    notes.push('isTripWithRange=true — trip start + end required on createRequest');
  }
  if (bookingFor) {
    const bfKey = bookingFor.key ?? bookingFor.id ?? bookingFor.value ?? '?';
    notes.push(`bookingFor from API: key=${bfKey} name=${bookingFor.name ?? bookingFor.label ?? '?'}`);
  } else if (travelInfo.requisitionFor?.some((o) => !isPlaceholderBookingOption(o))) {
    notes.push('requisitionFor had no default — will pick first employee from UI dropdown');
  } else if (travelInfo.requisitionFor?.length) {
    notes.push('requisitionFor API only placeholder options — will pick employee from UI');
  }

  return {
    travelType,
    bookingFor,
    tripType,
    skipTravelType,
    skipBookingFor,
    skipTripType,
    skipDates,
    requiresTripDates,
    notes,
  };
}
