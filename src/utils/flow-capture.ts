/**
 * Flow Capture — human shows UI once → evidence file for agent/page-object updates.
 *
 * Records: clicks, fills, keypress, navigations, funnel/requisition APIs,
 * suggested Playwright locators (role/text/testid/css).
 *
 * Output:
 *   test-results/captures/<label>-<ts>.jsonl   — event stream
 *   test-results/captures/<label>-<ts>.json    — summary + suggestedSteps
 *
 * Usage:
 *   const cap = await startFlowCapture(page, { label: 'hotel-dom' });
 *   await page.pause(); // human drives
 *   const { jsonPath } = await cap.stop();
 */

import * as fs from 'fs';
import * as path from 'path';
import { Page, Response } from '@playwright/test';
import logger from './logger';

export type FlowCaptureEvent =
  | {
      t: number;
      type: 'click' | 'fill' | 'change' | 'keydown';
      url: string;
      tag: string;
      role: string | null;
      name: string | null;
      text: string | null;
      testId: string | null;
      id: string | null;
      className: string | null;
      valuePreview: string | null;
      suggestedLocators: string[];
    }
  | {
      t: number;
      type: 'navigate';
      url: string;
      from?: string;
    }
  | {
      t: number;
      type: 'api';
      method: string;
      status: number;
      url: string;
      path: string;
    }
  | {
      t: number;
      type: 'note';
      message: string;
    };

export type FlowCaptureHandle = {
  stop: () => Promise<{ jsonlPath: string; jsonPath: string; events: FlowCaptureEvent[] }>;
  note: (message: string) => void;
  pathPrefix: string;
};

export type StartFlowCaptureOptions = {
  /** File label prefix e.g. hotel-dom, int-flight, custom */
  label: string;
  /** Extra URL substrings to log as API events */
  apiUrlIncludes?: string[];
};

const DEFAULT_API_MATCH = [
  '/api/v1/',
  '/requisition/',
  '/funnel/',
  'review-component',
  'add-to-itinerary',
  'search-hotels',
  'hotel-details',
];

function capturesDir(): string {
  const dir = path.join(process.cwd(), 'test-results', 'captures');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function stamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function buildSuggestedLocators(payload: {
  role: string | null;
  name: string | null;
  text: string | null;
  testId: string | null;
  id: string | null;
  tag: string;
  className: string | null;
}): string[] {
  const out: string[] = [];
  if (payload.testId) {
    out.push(`page.getByTestId('${escapeQuotes(payload.testId)}')`);
  }
  if (payload.role && payload.name) {
    out.push(
      `page.getByRole('${payload.role}', { name: /^${escapeRegex(payload.name)}$/i })`
    );
  } else if (payload.role) {
    out.push(`page.getByRole('${payload.role}')`);
  }
  if (payload.text && payload.text.length > 0 && payload.text.length <= 80) {
    out.push(`page.getByText(/^${escapeRegex(payload.text)}$/i)`);
  }
  if (payload.id) {
    out.push(`page.locator('#${cssEscape(payload.id)}')`);
  }
  if (payload.className) {
    const first = payload.className.split(/\s+/).filter(Boolean)[0];
    if (first && !/^(ng-|css-|sc-)/.test(first)) {
      out.push(`page.locator('.${cssEscape(first)}')`);
    }
  }
  if (payload.tag === 'button' || payload.tag === 'a') {
    // already covered by role
  }
  return [...new Set(out)].slice(0, 5);
}

function escapeQuotes(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cssEscape(s: string): string {
  return s.replace(/([ !"#$%&'()*+,./:;<=>?@[\\\]^`{|}~])/g, '\\$1');
}

function toSuggestedSteps(events: FlowCaptureEvent[]): string[] {
  const steps: string[] = [];
  for (const e of events) {
    if (e.type === 'navigate') {
      steps.push(`// navigate → ${e.url}`);
      continue;
    }
    if (e.type === 'api') {
      steps.push(`// API ${e.method} ${e.status} ${e.path}`);
      continue;
    }
    if (e.type === 'note') {
      steps.push(`// NOTE: ${e.message}`);
      continue;
    }
    if (e.type === 'click' || e.type === 'fill' || e.type === 'change' || e.type === 'keydown') {
      const loc = e.suggestedLocators[0] ?? `page.locator('${e.tag}')`;
      if (e.type === 'click') {
        steps.push(`await ${loc}.click(); // ${e.text || e.name || e.tag}`);
      } else if (e.type === 'fill' || e.type === 'change') {
        const v = e.valuePreview ? `'${escapeQuotes(e.valuePreview)}'` : "'…'";
        steps.push(`await ${loc}.fill(${v});`);
      } else if (e.type === 'keydown' && e.valuePreview) {
        steps.push(`await page.keyboard.press('${e.valuePreview}');`);
      }
    }
  }
  return steps;
}

/**
 * Start capturing user interactions + API/nav. Call stop() after page.pause() Resume.
 */
export async function startFlowCapture(
  page: Page,
  options: StartFlowCaptureOptions
): Promise<FlowCaptureHandle> {
  const label = options.label.replace(/[^a-zA-Z0-9_-]/g, '_');
  const ts = stamp();
  const pathPrefix = path.join(capturesDir(), `${label}-${ts}`);
  const jsonlPath = `${pathPrefix}.jsonl`;
  const jsonPath = `${pathPrefix}.json`;

  const events: FlowCaptureEvent[] = [];
  const apiMatchers = [...DEFAULT_API_MATCH, ...(options.apiUrlIncludes ?? [])];
  let lastUrl = page.url();
  let stopped = false;

  const append = (event: FlowCaptureEvent) => {
    if (stopped) {
      return;
    }
    events.push(event);
    fs.appendFileSync(jsonlPath, `${JSON.stringify(event)}\n`, 'utf8');
    if (event.type === 'click' || event.type === 'navigate' || event.type === 'api') {
      const brief =
        event.type === 'click'
          ? `click ${event.text || event.name || event.tag}`
          : event.type === 'navigate'
            ? `nav ${event.url}`
            : `api ${event.method} ${event.status} ${event.path}`;
      logger.info(`[FLOW CAPTURE] ${brief}`);
    }
  };

  // Bridge browser → Node (fire-and-forget from page)
  await page.exposeFunction('__q2tFlowCapture', (payload: Record<string, unknown>) => {
    const type = String(payload.type || 'click') as 'click' | 'fill' | 'change' | 'keydown';
    const role = (payload.role as string) || null;
    const name = (payload.name as string) || null;
    const text = (payload.text as string) || null;
    const testId = (payload.testId as string) || null;
    const id = (payload.id as string) || null;
    const className = (payload.className as string) || null;
    const tag = String(payload.tag || 'unknown');
    const valuePreview = (payload.valuePreview as string) || null;

    append({
      t: Date.now(),
      type,
      url: page.url(),
      tag,
      role,
      name,
      text,
      testId,
      id,
      className,
      valuePreview,
      suggestedLocators: buildSuggestedLocators({
        role,
        name,
        text,
        testId,
        id,
        tag,
        className,
      }),
    });
  });

  const wireScript = () => {
    // Shared in addInitScript + evaluate — keeps listeners across SPA navigations
    return `(() => {
      if (window.__q2tFlowCaptureWired) return;
      window.__q2tFlowCaptureWired = true;
      const pick = (el) => {
        if (!el || !(el instanceof HTMLElement)) return null;
        const role = el.getAttribute('role') ||
          (el.tagName === 'BUTTON' ? 'button' : el.tagName === 'A' ? 'link' :
          (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') ? 'textbox' :
          el.tagName === 'SELECT' ? 'combobox' : null);
        const name = el.getAttribute('aria-label') || el.getAttribute('name') || el.getAttribute('placeholder') || null;
        let text = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
        if (text.length > 80) text = text.slice(0, 80);
        return {
          tag: el.tagName.toLowerCase(),
          role, name,
          text: text || null,
          testId: el.getAttribute('data-testid'),
          id: el.id || null,
          className: (el.className && el.className.toString) ? el.className.toString() : null,
          valuePreview: (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) ? (el.value || '').slice(0, 60) : null
        };
      };
      const send = (type, el, extra) => {
        const base = pick(el);
        if (!base || typeof window.__q2tFlowCapture !== 'function') return;
        window.__q2tFlowCapture(Object.assign({ type: type }, base, extra || {}));
      };
      document.addEventListener('click', (e) => send('click', e.target), true);
      document.addEventListener('change', (e) => send('change', e.target), true);
      document.addEventListener('input', (e) => {
        const t = e.target;
        if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) {
          send('fill', t, { valuePreview: (t.value || '').slice(0, 60) });
        }
      }, true);
      document.addEventListener('keydown', (e) => {
        if (['Enter', 'Escape', 'Tab'].indexOf(e.key) >= 0) send('keydown', e.target, { valuePreview: e.key });
      }, true);
    })()`;
  };

  await page.addInitScript({ content: wireScript() });

  const injectListeners = async () => {
    await page.evaluate(wireScript()).catch(() => null);
  };

  await injectListeners();

  const onNav = async () => {
    const url = page.url();
    if (url === lastUrl) {
      return;
    }
    append({ t: Date.now(), type: 'navigate', url, from: lastUrl });
    lastUrl = url;
    await injectListeners();
  };

  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) {
      void onNav();
    }
  });

  const onResponse = (res: Response) => {
    const url = res.url();
    if (!apiMatchers.some((m) => url.includes(m))) {
      return;
    }
    let pathname = url;
    try {
      pathname = new URL(url).pathname;
    } catch {
      pathname = url.split('?')[0];
    }
    append({
      t: Date.now(),
      type: 'api',
      method: res.request().method(),
      status: res.status(),
      url: url.split('?')[0],
      path: pathname,
    });
  };
  page.on('response', onResponse);

  append({
    t: Date.now(),
    type: 'note',
    message: `Flow capture started label=${label} url=${page.url()}`,
  });
  append({ t: Date.now(), type: 'navigate', url: page.url() });

  logger.info('='.repeat(60));
  logger.info(`[FLOW CAPTURE] Recording → ${jsonlPath}`);
  logger.info('[FLOW CAPTURE] Click through the real UI. Resume Inspector when done.');
  logger.info('[FLOW CAPTURE] Agent will read .json summary to update locators.');
  logger.info('='.repeat(60));

  // eslint-disable-next-line no-console
  console.log(
    `\n🎥 FLOW CAPTURE ON\n` +
      `   Click the real flow in Chromium.\n` +
      `   File: ${jsonlPath}\n` +
      `   When finished → Resume in Playwright Inspector.\n`
  );

  return {
    pathPrefix,
    note: (message: string) => append({ t: Date.now(), type: 'note', message }),
    stop: async () => {
      stopped = true;
      page.off('response', onResponse);
      const suggestedSteps = toSuggestedSteps(events);
      const clicks = events.filter((e) => e.type === 'click').length;
      const apis = events.filter((e) => e.type === 'api').length;
      const navs = events.filter((e) => e.type === 'navigate').length;

      const summary = {
        label,
        startedAt: events[0]?.t ?? Date.now(),
        endedAt: Date.now(),
        finalUrl: page.url(),
        counts: { events: events.length, clicks, apis, navs },
        howToUse:
          'Feed this file to the agent: update funnel-locators.ts / page objects from suggestedSteps + click events. Do not invent selectors.',
        suggestedSteps,
        events,
      };
      fs.writeFileSync(jsonPath, JSON.stringify(summary, null, 2), 'utf8');
      logger.info(`[FLOW CAPTURE] Stopped — ${events.length} events → ${jsonPath}`);
      // eslint-disable-next-line no-console
      console.log(`\n✅ FLOW CAPTURE SAVED\n   ${jsonPath}\n   Tell agent: "update from capture ${path.basename(jsonPath)}"\n`);
      return { jsonlPath, jsonPath, events };
    },
  };
}

export function isFlowCaptureRequested(): boolean {
  return process.env.FUNNEL_CAPTURE === 'true' || process.env.FLOW_CAPTURE === 'true';
}
