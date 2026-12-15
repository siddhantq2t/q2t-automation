/**
 * Authentication Helper
 * Ensures user is logged in before running tests
 * If already logged in, skips login. If not, performs login automatically.
 */

import { Page, APIRequestContext } from '@playwright/test';
import { LoginPage } from '../pages/login.page';
import { LoginAPI } from '../api/login.api';
import { COOKIES, API_ENDPOINTS } from '../config/constants';
import config from '../config/env.config';
import logger from './logger';
import * as fs from 'fs';
import * as path from 'path';
import { T, PAUSE } from '../config/timeouts';

// Simple lock mechanism to prevent concurrent logins
let loginLock: Promise<boolean> | null = null;

// Session validation cache to avoid repeated API calls
// Cache structure: { sessionToken: string, isValid: boolean, timestamp: number }
// CRITICAL: Cache is shared across all tests, but each test context has its own cookies
// So we cache by sessionToken value to handle different contexts with same token
let sessionValidationCache: { sessionToken: string; isValid: boolean; timestamp: number } | null = null;
const SESSION_VALIDATION_CACHE_TTL = 30000; // 30 seconds cache

// Track last successful login timestamp to avoid re-validating immediately after login
let lastLoginTimestamp: number = 0;
const LOGIN_GRACE_PERIOD = 5000; // 5 seconds - if we just logged in, skip validation

// Store current browser context for API tests (used for 403 retry)
// This is set when ensureLoggedInAPI is called and used for automatic re-authentication
let currentBrowserContext: any = null;

/**
 * Clear session validation cache
 * Called when API calls return 403 to force re-authentication
 */
export function clearSessionCache(): void {
  sessionValidationCache = null;
  logger.info('[AUTH_HELPER] Session validation cache cleared');
}

/**
 * Get current browser context (stored when ensureLoggedInAPI is called)
 * Used for automatic re-authentication on 403 errors
 */
export function getCurrentBrowserContext(): any {
  return currentBrowserContext;
}

/**
 * Validate session token via API call (lightweight validation)
 * Uses /home/profile endpoint to verify session is actually valid
 * Implements caching to avoid repeated API calls within cache TTL
 * @param page - Playwright page object
 * @returns true if session is valid, false otherwise
 */
async function validateSessionViaAPI(page: Page): Promise<boolean> {
  try {
    // Get session token from cookies
    const allCookies = await page.context().cookies();
    const sessionToken = allCookies.find(c => c.name === COOKIES.SESSION_TOKEN)?.value;
    
    logger.info(`[AUTH_HELPER] [validateSessionViaAPI] Cookies in context: ${allCookies.length}, Session-Token: ${sessionToken ? `${sessionToken.substring(0, 10)}...` : 'NOT FOUND'}`);

    if (!sessionToken) {
      logger.info('[AUTH_HELPER] [validateSessionViaAPI] No Session-Token cookie found in context');
      // Clear cache if no token
      sessionValidationCache = null;
      return false;
    }

    // Check cache first (avoid repeated API calls)
    const now = Date.now();
    
    // If we just logged in recently (within grace period), assume session is valid
    if ((now - lastLoginTimestamp) < LOGIN_GRACE_PERIOD) {
      logger.info(`[AUTH_HELPER] Recently logged in (${Math.round((now - lastLoginTimestamp) / 1000)}s ago), skipping validation`);
      return true;
    }
    
    // Check validation cache
    if (sessionValidationCache && 
        sessionValidationCache.sessionToken === sessionToken &&
        (now - sessionValidationCache.timestamp) < SESSION_VALIDATION_CACHE_TTL) {
      logger.info(`[AUTH_HELPER] Using cached session validation result (${Math.round((now - sessionValidationCache.timestamp) / 1000)}s ago)`);
      return sessionValidationCache.isValid;
    }

    // Make lightweight API call to validate session
    // This matches the UI validation pattern (isLoggedIn.js)
    logger.info('[AUTH_HELPER] Validating session via API (not in cache)...');
    const response = await page.request.get(`${config.apiBaseUrl}${API_ENDPOINTS.PROFILE}`, {
      headers: {
        'Cookie': `${COOKIES.SESSION_TOKEN}=${sessionToken}`,
        'Content-Type': 'application/json',
      },
      timeout: T.element, // 10 second timeout
    });

    const status = response.status();
    if (status === 200) {
      const body = await response.json();
      // If response has status "Success", session is valid (matches UI validation)
      if (body.status?.toLowerCase() === 'success') {
        // Cache the valid result
        sessionValidationCache = {
          sessionToken,
          isValid: true,
          timestamp: now,
        };
        logger.info('[AUTH_HELPER] ✅ Session token validated via API (cached)');
        return true;
      } else {
        // API returned 200 but status is not "Success" - session might be invalid
        logger.warn(`[AUTH_HELPER] ⚠️  Session validation returned 200 but status is not "Success": ${body.status}`);
        // Cache the invalid result
        sessionValidationCache = {
          sessionToken,
          isValid: false,
          timestamp: now,
        };
        return false;
      }
    } else if (status === 401 || status === 403) {
      // Unauthorized/Forbidden - session is definitely invalid
      logger.warn(`[AUTH_HELPER] ⚠️  Session token validation failed - HTTP ${status} (Unauthorized/Forbidden)`);
      // Cache the invalid result
      sessionValidationCache = {
        sessionToken,
        isValid: false,
        timestamp: now,
      };
      return false;
    } else {
      // Other HTTP errors (500, 502, etc.) - might be transient server issues
      // Don't fail validation on server errors - assume session is valid if cookie exists
      // This prevents unnecessary logins due to server issues
      logger.warn(`[AUTH_HELPER] ⚠️  Session validation returned HTTP ${status} (server error, assuming valid)`);
      // Don't cache server errors - allow retry
      return true; // Assume valid on server errors to prevent unnecessary logins
    }
  } catch (error) {
    // Don't cache errors - they might be transient (network issues, etc.)
    // CRITICAL: On transient errors, assume session is valid if cookie exists
    // This prevents unnecessary logins due to network issues
    logger.warn(`[AUTH_HELPER] ⚠️  Session validation error (transient?): ${error}`);
    logger.info('[AUTH_HELPER] Assuming session is valid due to transient error (Session-Token cookie exists)');
    // Return true on transient errors if we have a session token
    // This prevents false negatives that trigger unnecessary logins
    return true;
  }
}

/**
 * Ensure user is logged in (UI context)
 * Validates session token via API before assuming user is logged in
 * If session is expired/invalid, automatically logs in
 * Main priority: At any time if session gets deactivated, activate it again instantly
 * @param page - Playwright page object
 * @param skipValidation - Optional: Skip API validation (for login test suites only)
 * @returns true if logged in (or successfully logged in), false otherwise
 */
export async function ensureLoggedIn(page: Page, skipValidation: boolean = false): Promise<boolean> {
  // Get test name from page context for better logging (if available)
  const testTitle = (page as any).testTitle || (page as any).testInfo?.title || 'Unknown Test';
  const contextId = (page.context() as any).id || 'unknown';
  logger.info(`[AUTH_HELPER] [${testTitle}] [Context: ${contextId.substring(0, 8)}] Checking login status...`);

  const loginPage = new LoginPage(page);
  const maxRetries = 2;
  let attempt = 0;

  while (attempt <= maxRetries) {
    attempt++;
    if (attempt > 1) {
      logger.info(`[AUTH_HELPER] [${testTitle}] Retry attempt ${attempt - 1}/${maxRetries}...`);
    }

    // Step 1: Check if Session-Token cookie exists
    // Get all cookies for debugging
    const allCookies = await page.context().cookies();
    const sessionToken = await loginPage.getSessionToken();
    const hasSessionToken = sessionToken !== null;
    // Check if storageState file exists (should have cookies pre-loaded)
    const authFile = path.join(process.cwd(), 'test-data/.auth-state.json');
    const storageStateExists = fs.existsSync(authFile);
    logger.info(`[AUTH_HELPER] [${testTitle}] StorageState file exists: ${storageStateExists}`);
    logger.info(`[AUTH_HELPER] [${testTitle}] Session-Token check: ${hasSessionToken ? 'FOUND' : 'NOT FOUND'}`);
    logger.info(`[AUTH_HELPER] [${testTitle}] Total cookies in context: ${allCookies.length}, Session-Token: ${sessionToken ? `${sessionToken.substring(0, 10)}...` : 'null'}`);
    if (hasSessionToken) {
      const sessionCookie = allCookies.find(c => c.name === COOKIES.SESSION_TOKEN);
      logger.info(`[AUTH_HELPER] [${testTitle}] Session-Token details: Domain: ${sessionCookie?.domain}, Path: ${sessionCookie?.path}, Expires: ${sessionCookie?.expires ? new Date(sessionCookie.expires * 1000).toISOString() : 'Session'}`);
    } else if (storageStateExists) {
      logger.warn(`[AUTH_HELPER] [${testTitle}] ⚠️  StorageState exists but Session-Token not found in context - storageState may be invalid or expired`);
      // If storageState exists but no token found, it's likely expired or invalid
      // We'll need to login to create a new one
    }
    
    if (hasSessionToken) {
      // Session token exists - check if we just logged in (grace period)
      const now = Date.now();
      
      // IMPORTANT: If we have a session token AND storageState exists, 
      // we can be more confident the session is valid (storageState was loaded by Playwright)
      // Only validate if storageState doesn't exist or if we're past the grace period
      const shouldValidate = !storageStateExists || (now - lastLoginTimestamp) >= LOGIN_GRACE_PERIOD;
      
      if (storageStateExists && !shouldValidate) {
        logger.info(`[AUTH_HELPER] [${testTitle}] Session-Token found with valid storageState, skipping validation (storageState loaded by Playwright)`);
        const currentUrl = page.url();
        if (currentUrl.includes('/login')) {
          logger.info(`[AUTH_HELPER] [${testTitle}] Navigating to home...`);
          await page.goto(`${config.baseUrl}/home/`, { waitUntil: 'networkidle', timeout: T.element });
          await page.waitForTimeout(PAUSE.medium);
        }
        logger.info(`[AUTH_HELPER] [${testTitle}] ✅ User is logged in (storageState + Session-Token), current page: ${page.url()}`);
        return true;
      }
      const timeSinceLogin = now - lastLoginTimestamp;
      logger.info(`[AUTH_HELPER] [${testTitle}] Grace period check: ${timeSinceLogin}ms since last login (threshold: ${LOGIN_GRACE_PERIOD}ms)`);
      
      if (timeSinceLogin < LOGIN_GRACE_PERIOD) {
        logger.info(`[AUTH_HELPER] [${testTitle}] ✅ Session-Token found and recently logged in (${Math.round(timeSinceLogin / 1000)}s ago), skipping validation`);
        const currentUrl = page.url();
        if (currentUrl.includes('/login')) {
          logger.info(`[AUTH_HELPER] [${testTitle}] Navigating to home after recent login...`);
          await page.goto(`${config.baseUrl}/home/`, { waitUntil: 'networkidle', timeout: T.element });
          await page.waitForTimeout(PAUSE.medium);
        }
        logger.info(`[AUTH_HELPER] [${testTitle}] ✅ User is logged in (recent login), current page: ${page.url()}`);
        return true;
      }
      
      // Session token exists - but we need to validate it's actually valid
      // CRITICAL: Don't assume cookie presence means valid session
      logger.info(`[AUTH_HELPER] [${testTitle}] Session-Token cookie found (token: ${sessionToken.substring(0, 10)}...), validating via API...`);
      const cacheMatch = sessionValidationCache && sessionValidationCache.sessionToken === sessionToken;
      logger.info(`[AUTH_HELPER] [${testTitle}] Cache state: ${sessionValidationCache ? `Cached Token: ${sessionValidationCache.sessionToken.substring(0, 10)}..., Current Token: ${sessionToken.substring(0, 10)}..., Match: ${cacheMatch}, Valid: ${sessionValidationCache.isValid}, Age: ${Math.round((now - sessionValidationCache.timestamp) / 1000)}s` : 'No cache'}`);
      
      // Validate session via API (unless explicitly skipped for login test suites)
      if (!skipValidation) {
        logger.info(`[AUTH_HELPER] [${testTitle}] Calling validateSessionViaAPI...`);
        const isValid = await validateSessionViaAPI(page);
        logger.info(`[AUTH_HELPER] [${testTitle}] Validation result: ${isValid ? 'VALID' : 'INVALID'}`);
        
        if (isValid) {
          // Session is valid - check if we're on the right page
          const currentUrl = page.url();
          if (currentUrl.includes('/login')) {
            // Valid session but on login page - navigate to home
            logger.info(`[AUTH_HELPER] [${testTitle}] Valid session but on login page, navigating to home...`);
            await page.goto(`${config.baseUrl}/home/`, { waitUntil: 'networkidle', timeout: T.element });
            await page.waitForTimeout(PAUSE.medium);
          }
          logger.info(`[AUTH_HELPER] [${testTitle}] ✅ User is logged in (validated session), current page: ${page.url()}`);
          return true;
        } else {
          // Session token exists but is invalid/expired
          logger.warn(`[AUTH_HELPER] [${testTitle}] ⚠️  Session-Token cookie exists but is invalid/expired. Will re-login...`);
          // Clear invalid cookie and cache
          await page.context().clearCookies();
          sessionValidationCache = null; // Clear cache on invalid session
          lastLoginTimestamp = 0; // Reset login timestamp
          logger.info(`[AUTH_HELPER] [${testTitle}] Cleared cookies and cache, proceeding to login...`);
          // Fall through to login flow
        }
      } else {
        // Skip validation (for login test suites) - just check we're not on login page
        const currentUrl = page.url();
        if (currentUrl.includes('/login')) {
          // We have a session token but are on login page - might be expired
          // Try navigating to a protected page to verify
          logger.info('[AUTH_HELPER] Session token exists but on login page, verifying via navigation...');
          try {
            await page.goto(`${config.baseUrl}/home/`, { waitUntil: 'networkidle', timeout: T.element });
            await page.waitForTimeout(PAUSE.long);
            const newUrl = page.url();
            if (newUrl.includes('/login')) {
              logger.warn('[AUTH_HELPER] ⚠️  Session token exists but expired (redirected to login). Will re-login...');
              // Session expired, will fall through to login flow
            } else {
              // Session is valid
              logger.info(`[AUTH_HELPER] ✅ User is logged in (session token verified), current page: ${newUrl}`);
              return true;
            }
          } catch (error) {
            logger.warn(`[AUTH_HELPER] Error verifying session: ${error}, will attempt login...`);
          }
        } else {
          // Session token exists and we're not on login page - we're good!
          logger.info(`[AUTH_HELPER] ✅ User is logged in (Session-Token cookie present), current page: ${currentUrl}`);
          return true;
        }
      }
    }

    // Step 2: Perform login (session token not found or expired)
    logger.info(`[AUTH_HELPER] [${testTitle}] ⚠️  Session-Token cookie not found or expired, performing login...`);

    try {
      // Navigate to login page
      await loginPage.navigate();
      
      // Wait for login form to be ready
      await page.waitForSelector('input[name="username"], input[name="password"]', { timeout: T.element });
      
      // Perform 2-step login
      logger.info('[AUTH_HELPER] Entering username...');
      await loginPage.enterUsername(config.testUser.username);
      
      logger.info('[AUTH_HELPER] Clicking Continue...');
      await loginPage.clickContinue();
      
      // Wait for password field to appear
      await page.waitForSelector('input[name="password"]', { timeout: T.element });
      await page.waitForTimeout(PAUSE.medium); // Additional wait for form transition
      
      logger.info('[AUTH_HELPER] Entering password...');
      await loginPage.enterPassword(config.testUser.password);
      
      logger.info('[AUTH_HELPER] Clicking Login...');
      await loginPage.clickLogin();
      
      // Wait for login to complete - check for session token OR redirect to home
      logger.info('[AUTH_HELPER] Waiting for login to complete...');
      
      // Wait for either redirect to home OR session token to be set
      await Promise.race([
        // Option 1: Wait for redirect to home
        page.waitForURL(
          (url) => {
            const pathname = url.pathname;
            return !pathname.includes('/login') && (pathname.includes('/home') || pathname === '/');
          },
          { timeout: T.element }
        ).then(() => true),
        // Option 2: Wait for session token to be set (polling)
        new Promise<boolean>((resolve) => {
          const checkInterval = setInterval(async () => {
            const token = await loginPage.getSessionToken();
            if (token) {
              clearInterval(checkInterval);
              resolve(true);
            }
          }, 500);
          setTimeout(() => {
            clearInterval(checkInterval);
            resolve(false); // Timeout after 20 seconds
          }, 20000);
        })
      ]);
      
      // Wait for network to be idle
      await page.waitForLoadState('networkidle', { timeout: T.element }).catch(() => {
        logger.warn('[AUTH_HELPER] Network idle timeout, continuing...');
      });
      
      // Verify login was successful
      const hasSessionToken = await loginPage.isLoggedIn();
      const finalUrl = page.url();
      const isOnHome = finalUrl.includes('/home') || finalUrl.includes('/dashboard') || finalUrl === config.baseUrl || finalUrl === `${config.baseUrl}/`;
      
      logger.info(`[AUTH_HELPER] Login verification - Session token: ${hasSessionToken ? '✅' : '❌'}, URL: ${finalUrl}, On home: ${isOnHome}`);
      
      if (hasSessionToken) {
        // If we have session token but not on home, navigate to home
        if (!isOnHome) {
          logger.info('[AUTH_HELPER] Session token found but not on home page, navigating to /home...');
          try {
            await page.goto(`${config.baseUrl}/home/`, { waitUntil: 'domcontentloaded', timeout: T.element });
          } catch (navError) {
            const msg = navError instanceof Error ? navError.message : String(navError);
            if (!msg.includes('interrupted by another navigation') && !page.url().includes('/home')) {
              throw navError;
            }
          }
          await page.waitForURL(/\/home/, { timeout: T.element }).catch(() => null);
          
          const afterNavUrl = page.url();
          // Check if navigation redirected to login (session expired immediately)
          if (afterNavUrl.includes('/login')) {
            logger.warn('[AUTH_HELPER] ⚠️  Session expired immediately after login! Will retry...');
            continue; // Retry login
          }
        }
        
        // Final verification: ensure we're logged in and on home
        const finalCheck = await loginPage.isLoggedIn();
        const finalUrlCheck = page.url();
        const finalIsOnHome = finalUrlCheck.includes('/home') || finalUrlCheck.includes('/dashboard') || finalUrlCheck === config.baseUrl || finalUrlCheck === `${config.baseUrl}/`;
        
        if (finalCheck && finalIsOnHome) {
          // Update last login timestamp and cache
          lastLoginTimestamp = Date.now();
          // Get the new session token and cache it as valid
          const newSessionToken = await loginPage.getSessionToken();
          if (newSessionToken) {
            sessionValidationCache = {
              sessionToken: newSessionToken,
              isValid: true,
              timestamp: lastLoginTimestamp,
            };
            logger.info(`[AUTH_HELPER] [${testTitle}] Cached session token: ${newSessionToken.substring(0, 10)}...`);
            
            // CRITICAL: Save storageState after successful login so other tests can use it
            // This ensures cookies are available for all test contexts
            try {
              const storageState = await page.context().storageState();
              const authFile = path.join(process.cwd(), 'test-data/.auth-state.json');
              const authDir = path.dirname(authFile);
              if (!fs.existsSync(authDir)) {
                fs.mkdirSync(authDir, { recursive: true });
              }
              fs.writeFileSync(authFile, JSON.stringify(storageState, null, 2));
              logger.info(`[AUTH_HELPER] [${testTitle}] ✅ Saved storageState to ${authFile} - other tests can now use this session`);
            } catch (error) {
              logger.warn(`[AUTH_HELPER] [${testTitle}] ⚠️  Failed to save storageState: ${error}`);
            }
          }
          logger.info(`[AUTH_HELPER] [${testTitle}] ✅ Login successful and verified on home page (timestamp: ${lastLoginTimestamp})`);
          return true;
        } else {
          logger.warn(`[AUTH_HELPER] ⚠️  Login verification failed - Token: ${finalCheck}, URL: ${finalUrlCheck}, On home: ${finalIsOnHome}`);
          if (attempt <= maxRetries) {
            continue; // Retry
          }
        }
      } else {
        // Check if we're on login page with error
        const errorMessage = await loginPage.getStep2Error().catch(() => '');
        if (errorMessage) {
          logger.error(`[AUTH_HELPER] ❌ Login failed with error: ${errorMessage}`);
        } else {
          logger.error('[AUTH_HELPER] ❌ Login failed - session token not found and no error message');
        }
        
        if (attempt <= maxRetries) {
          logger.info(`[AUTH_HELPER] Will retry login (attempt ${attempt}/${maxRetries})...`);
          await page.waitForTimeout(PAUSE.long); // Wait before retry
          continue;
        }
      }
    } catch (error) {
      logger.error(`[AUTH_HELPER] ❌ Login error: ${error}`);
      // Log current page state for debugging
      const currentUrl = page.url();
      const hasToken = await loginPage.isLoggedIn();
      logger.error(`[AUTH_HELPER] Current state - URL: ${currentUrl}, Has token: ${hasToken}`);
      
      if (attempt <= maxRetries) {
        logger.info(`[AUTH_HELPER] Will retry login after error (attempt ${attempt}/${maxRetries})...`);
        await page.waitForTimeout(PAUSE.long); // Wait before retry
        continue;
      }
    }
    
    // If we get here, all retries exhausted
    logger.error(`[AUTH_HELPER] ❌ Login failed after ${maxRetries} retries`);
    return false;
  }

  // Should never reach here, but just in case
  return false;
}

/**
 * Validate session token by making a lightweight API call
 * @param request - Playwright API request context
 * @param sessionToken - Session token to validate (optional, will try to get from context if not provided)
 * @param context - Browser context to get cookies from (optional)
 * @returns true if session is valid, false otherwise
 */
async function validateSessionToken(
  request: APIRequestContext,
  sessionToken?: string,
  context?: any
): Promise<boolean> {
  // Get session token from context if not provided
  if (!sessionToken && context) {
    try {
      const cookies = await context.cookies();
      const cookie = cookies.find(
        (c: any) => c.name === COOKIES.SESSION_TOKEN
      );
      sessionToken = cookie?.value;
    } catch (error) {
      logger.warn(`[AUTH_HELPER] Could not get session token from context: ${error}`);
    }
  }

  if (!sessionToken) {
    logger.warn('[AUTH_HELPER] ⚠️  No session token available for validation');
    return false;
  }

  try {
    // Use a lightweight endpoint to validate session
    // Pass session token as cookie header
    const response = await request.get(`${config.apiBaseUrl}${API_ENDPOINTS.PROFILE}`, {
      headers: {
        'Content-Type': 'application/json',
        'Cookie': `${COOKIES.SESSION_TOKEN}=${sessionToken}`,
      },
    });
    
    const status = response.status();
    if (status === 200) {
      const body = await response.json();
      // If response has status "Success", session is valid
      if (body.status === 'Success') {
        logger.info('[AUTH_HELPER] ✅ Session token is valid');
        return true;
      }
    }
    
    logger.warn(`[AUTH_HELPER] ⚠️  Session token validation failed - HTTP ${status}`);
    return false;
  } catch (error) {
    logger.warn(`[AUTH_HELPER] ⚠️  Session token validation error: ${error}`);
    return false;
  }
}

/**
 * Ensure user is logged in (API context)
 * Checks session token cookie, validates it, and logs in via API if needed
 * Uses a lock mechanism to prevent concurrent logins that could invalidate sessions
 * @param request - Playwright API request context
 * @param context - Browser context (for setting cookies)
 * @returns true if logged in (or successfully logged in), false otherwise
 */
export async function ensureLoggedInAPI(
  request: APIRequestContext,
  context?: any,
  forceReAuth: boolean = false
): Promise<boolean> {
  const testTitle = (context as any)?.testTitle || 'API_TEST';
  logger.info(`[AUTH_HELPER] [${testTitle}] Checking API login status...${forceReAuth ? ' (FORCED RE-AUTH)' : ''}`);
  
  // Store context for 403 retry handling in API calls
  if (context) {
    currentBrowserContext = context;
  }

  const now = Date.now();
  const timeSinceLogin = now - lastLoginTimestamp;
  
  // Step 1: Check grace period first (most efficient - skip all checks if recently logged in)
  // BUT: If forceReAuth is true (e.g., after a 403 error), skip grace period and force re-authentication
  if (!forceReAuth && timeSinceLogin < LOGIN_GRACE_PERIOD) {
    logger.info(`[AUTH_HELPER] [${testTitle}] ✅ Recently logged in (${Math.round(timeSinceLogin / 1000)}s ago), skipping validation`);
    return true;
  }
  
  // If forceReAuth is true, clear cache and reset login timestamp to force fresh login
  if (forceReAuth) {
    logger.info(`[AUTH_HELPER] [${testTitle}] 🔄 Force re-authentication requested (e.g., after 403 error), clearing cache and resetting login timestamp`);
    sessionValidationCache = null;
    lastLoginTimestamp = 0; // Reset to force fresh login
    if (context) {
      try {
        await context.clearCookies();
        logger.info(`[AUTH_HELPER] [${testTitle}] Cleared cookies from context for forced re-authentication`);
      } catch (error) {
        logger.warn(`[AUTH_HELPER] Could not clear cookies: ${error}`);
      }
    }
  }
  
  // Step 2: Check cache FIRST (before checking context cookies)
  // This allows API tests to share the same cached session token even if contexts are different
  // Backend sets SESSION_TOKEN_MAX_AGE = 3600 seconds (1 hour)
  // We use a shorter cache TTL (30s) and validate more frequently to catch server-side invalidations
  // BUT: Trust very fresh cache (< 5s) for performance, validate older cache to catch expired tokens
  const FRESH_CACHE_THRESHOLD = 5000; // 5 seconds - trust cache if fresher than this
  if (sessionValidationCache && 
      (now - sessionValidationCache.timestamp) < SESSION_VALIDATION_CACHE_TTL &&
      sessionValidationCache.isValid) {
    const cacheAge = now - sessionValidationCache.timestamp;
    // If cache is very fresh (< 5 seconds), trust it for performance
    if (cacheAge < FRESH_CACHE_THRESHOLD) {
      logger.info(`[AUTH_HELPER] [${testTitle}] ✅ Using fresh cached session validation (${Math.round(cacheAge / 1000)}s ago, token: ${sessionValidationCache.sessionToken.substring(0, 10)}...)`);
      return true;
    }
    // If cache is older (> 5 seconds but < 30 seconds), re-validate to catch expired tokens
    // This balances performance (avoiding validation on every call) with reliability (catching expired tokens)
    logger.info(`[AUTH_HELPER] [${testTitle}] Cache is ${Math.round(cacheAge / 1000)}s old, re-validating token to ensure it's still valid...`);
    // Continue to validation step below
  }

  // Step 3: Check if session token exists in cookies (if context provided)
  let sessionToken: any = null;
  if (context) {
    try {
      const cookies = await context.cookies();
      sessionToken = cookies.find(
        (cookie: any) => cookie.name === COOKIES.SESSION_TOKEN
      );
      logger.info(`[AUTH_HELPER] [${testTitle}] Session-Token check: ${sessionToken?.value ? 'FOUND' : 'NOT FOUND'}`);
    } catch (error) {
      // Context might not be available, continue with login
      logger.info(`[AUTH_HELPER] [${testTitle}] Could not check cookies, proceeding with login`);
    }
  }

  // Step 4: If session token exists in context, validate it
  // OR if we have a cached token but cache is old, validate it
  const tokenToValidate = sessionToken?.value || (sessionValidationCache && sessionValidationCache.isValid ? sessionValidationCache.sessionToken : null);
  
  if (tokenToValidate) {
    // Check if this token matches the cached token AND cache is fresh (< 5s)
    if (sessionToken?.value && sessionValidationCache && 
        sessionValidationCache.sessionToken === sessionToken.value &&
        (now - sessionValidationCache.timestamp) < FRESH_CACHE_THRESHOLD &&
        sessionValidationCache.isValid) {
      logger.info(`[AUTH_HELPER] [${testTitle}] ✅ Context token matches fresh cached token, using cache`);
      return true;
    }
    
    // Validate via API (cache expired, token mismatch, or no context token)
    logger.info(`[AUTH_HELPER] [${testTitle}] Validating session token via API...`);
    const isValid = await validateSessionToken(request, tokenToValidate, context);
    if (isValid) {
      // Update cache
      sessionValidationCache = {
        sessionToken: tokenToValidate,
        isValid: true,
        timestamp: now,
      };
      logger.info(`[AUTH_HELPER] [${testTitle}] ✅ User is already logged in with valid session (API) - cached`);
      return true;
    } else {
      logger.warn(`[AUTH_HELPER] [${testTitle}] ⚠️  Session token exists but is invalid, will re-login`);
      // Clear invalid cache
      sessionValidationCache = null;
      // Clear invalid cookie if context is provided
      if (context) {
        try {
          await context.clearCookies();
        } catch (error) {
          logger.warn(`[AUTH_HELPER] Could not clear cookies: ${error}`);
        }
      }
    }
  }

  // Step 3: Need to login - use lock to prevent concurrent logins
  if (loginLock) {
    logger.info('[AUTH_HELPER] ⏳ Another login is in progress, waiting...');
    const result = await loginLock;
    // After waiting, get the new session token and validate it
    if (result && context) {
      try {
        const cookies = await context.cookies();
        const newSessionToken = cookies.find(
          (c: any) => c.name === COOKIES.SESSION_TOKEN
        );
        if (newSessionToken?.value) {
          const isValid = await validateSessionToken(request, newSessionToken.value, context);
          if (isValid) {
            logger.info('[AUTH_HELPER] ✅ Login completed by another test, session is valid');
            return true;
          }
        }
      } catch (error) {
        logger.warn(`[AUTH_HELPER] Could not validate session after waiting: ${error}`);
      }
    }
    // If login failed or session invalid, proceed with our own login
    logger.warn('[AUTH_HELPER] ⚠️  Previous login did not result in valid session, proceeding with new login');
  }

  logger.info(`[AUTH_HELPER] [${testTitle}] ⚠️  User is not logged in (API), performing login...`);

  // Create login promise and store as lock
  loginLock = (async (): Promise<boolean> => {
    try {
      const loginAPI = new LoginAPI(request, config.apiBaseUrl);
      
      const loginResponse = await loginAPI.login({
        loginid: config.testUser.username,
        password: config.testUser.password,
      });

      if (loginResponse.status === 'Success' && loginResponse.data?.apiKey) {
        // Set session token cookie if context is provided
        if (context) {
          await context.addCookies([
            {
              name: COOKIES.SESSION_TOKEN,
              value: loginResponse.data.apiKey,
              domain: new URL(config.apiBaseUrl).hostname,
              path: '/',
            },
          ]);
        }

        // Update cache and timestamp after successful login
        lastLoginTimestamp = Date.now();
        sessionValidationCache = {
          sessionToken: loginResponse.data.apiKey,
          isValid: true,
          timestamp: lastLoginTimestamp,
        };
        logger.info(`[AUTH_HELPER] [${testTitle}] ✅ API login successful (timestamp: ${lastLoginTimestamp})`);
        return true;
      } else {
        logger.error(`[AUTH_HELPER] ❌ API login failed: ${loginResponse.errorDetails || 'Unknown error'}`);
        return false;
      }
    } catch (error) {
      logger.error(`[AUTH_HELPER] ❌ API login error: ${error}`);
      return false;
    } finally {
      // Clear lock after login attempt completes
      loginLock = null;
    }
  })();

  const result = await loginLock;
  return result;
}

/**
 * Check if user is logged in (UI context)
 * @param page - Playwright page object
 * @returns true if logged in, false otherwise
 */
export async function isLoggedIn(page: Page): Promise<boolean> {
  const loginPage = new LoginPage(page);
  return await loginPage.isLoggedIn();
}

/**
 * Check if user is logged in (API context)
 * @param context - Browser context
 * @returns true if logged in, false otherwise
 */
export async function isLoggedInAPI(context: any): Promise<boolean> {
  try {
    const cookies = await context.cookies();
    const sessionToken = cookies.find(
      (cookie: any) => cookie.name === COOKIES.SESSION_TOKEN
    );
    return sessionToken && sessionToken.value ? true : false;
  } catch (error) {
    return false;
  }
}

