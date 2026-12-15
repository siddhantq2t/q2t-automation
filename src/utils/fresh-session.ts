/**
 * Fresh browser/session for funnel runs — no stale auth or paused browser reuse.
 */

import * as fs from 'fs';
import * as path from 'path';
import logger from './logger';

const AUTH_FILE = path.join(process.cwd(), 'test-data/.auth-state.json');

export function isFreshSessionRequested(): boolean {
  return process.env.FRESH_SESSION === 'true';
}

/** Delete cached storageState so next login uses .env credentials */
export function clearAuthStateFileIfFreshSession(): void {
  if (!isFreshSessionRequested()) {
    return;
  }
  if (fs.existsSync(AUTH_FILE)) {
    fs.unlinkSync(AUTH_FILE);
    logger.info(`[FRESH SESSION] Removed cached auth: ${AUTH_FILE}`);
  }
}
