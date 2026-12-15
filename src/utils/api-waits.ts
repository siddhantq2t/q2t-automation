/**
 * API-first waits — backend contract = primary source of truth for page readiness.
 */

import { Page, Response } from '@playwright/test';
import { API_ENDPOINTS } from '../config/constants';
import { T } from '../config/timeouts';

type ApiWaitOptions = {
  method?: string;
  status?: number | number[];
  timeout?: number;
};

function statusOk(res: Response, expected?: number | number[]): boolean {
  if (!expected) {
    return res.status() >= 200 && res.status() < 300;
  }
  const codes = Array.isArray(expected) ? expected : [expected];
  return codes.includes(res.status());
}

export function matchesApi(
  res: Response,
  endpoint: string,
  options: ApiWaitOptions = {}
): boolean {
  if (!res.url().includes(endpoint)) {
    return false;
  }
  if (options.method && res.request().method() !== options.method) {
    return false;
  }
  return statusOk(res, options.status);
}

export async function waitForApi(
  page: Page,
  endpoint: string,
  options: ApiWaitOptions = {}
): Promise<Response | null> {
  return page
    .waitForResponse((res) => matchesApi(res, endpoint, options), {
      timeout: options.timeout ?? T.page,
    })
    .catch(() => null);
}

export async function waitForRequisitionApi(
  page: Page,
  key: keyof Pick<
    typeof API_ENDPOINTS,
    | 'TRAVEL_INFO'
    | 'ADD_SERVICES'
    | 'SAVE_PASSPORT_DETAILS'
    | 'REVIEW_FORM'
    | 'SUBMIT_REQUEST'
    | 'SAVE_REQUISITION'
    | 'REQUEST_DETAILS'
  >,
  options: ApiWaitOptions = {}
): Promise<Response | null> {
  const method =
    options.method ??
    (key === 'REVIEW_FORM' || key === 'TRAVEL_INFO' || key === 'REQUEST_DETAILS' ? 'GET' : 'POST');
  return waitForApi(page, API_ENDPOINTS[key], { ...options, method });
}

export async function waitForFunnelApi(
  page: Page,
  key: keyof Pick<
    typeof API_ENDPOINTS,
    | 'FUNNEL_ADD_TO_ITINERARY'
    | 'FUNNEL_TRAVELLER_VALIDATE'
    | 'FUNNEL_REVIEW_STREAM'
    | 'FUNNEL_SELECT_SEAT'
  >,
  options: ApiWaitOptions = {}
): Promise<Response | null> {
  const method = options.method ?? (key === 'FUNNEL_REVIEW_STREAM' ? 'GET' : 'POST');
  return waitForApi(page, API_ENDPOINTS[key], { ...options, method });
}
