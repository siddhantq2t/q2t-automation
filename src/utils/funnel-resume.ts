import * as fs from 'fs';
import * as path from 'path';
import logger from './logger';

export type FunnelResumeState = {
  url: string;
  step: 'review' | 'listing' | 'createRequest';
  savedAt: string;
};

const RESUME_FILE = path.join(process.cwd(), 'test-data/funnel-resume-state.json');

export function saveFunnelResumeState(state: Omit<FunnelResumeState, 'savedAt'>): void {
  const payload: FunnelResumeState = { ...state, savedAt: new Date().toISOString() };
  fs.mkdirSync(path.dirname(RESUME_FILE), { recursive: true });
  fs.writeFileSync(RESUME_FILE, JSON.stringify(payload, null, 2));
  logger.info(`[FUNNEL RESUME] Saved resume state (${state.step}): ${state.url}`);
}

export function loadFunnelResumeState(): FunnelResumeState | null {
  if (!fs.existsSync(RESUME_FILE)) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(RESUME_FILE, 'utf-8')) as FunnelResumeState;
  } catch {
    return null;
  }
}
