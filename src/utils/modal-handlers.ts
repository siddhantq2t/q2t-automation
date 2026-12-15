/**
 * Modal and Popup Handlers
 * Provides utilities for handling various popups, modals, and confirmation dialogs
 * Ported and enhanced from hotels automation branch
 */

import { Page, Locator } from '@playwright/test';
import logger from './logger';
import { T, PAUSE } from '../config/timeouts';

/**
 * Generic popup handler with multiple strategies
 * @param page - Playwright page object
 * @param popupText - Text to identify the popup (optional)
 * @param options - Handler options
 */
export async function handleGenericPopup(
  page: Page,
  popupText?: string,
  options: {
    timeout?: number;
    action?: 'continue' | 'close' | 'cancel';
    buttonText?: string;
  } = {}
): Promise<boolean> {
  const { timeout = T.probeLong, action = 'continue', buttonText } = options;
  
  try {
    // Wait a bit for popup to appear
    await page.waitForTimeout(PAUSE.long);
    
    // Check if popup exists
    let popupVisible = false;
    
    if (popupText) {
      const popupLocator = page.getByText(popupText, { exact: false });
      popupVisible = await popupLocator.isVisible({ timeout }).catch(() => false);
    } else {
      // Check for common popup indicators
      const dialogLocator = page.locator('[role="dialog"], .modal, [class*="popup" i], [class*="dialog" i]');
      const dialogCount = await dialogLocator.count();
      popupVisible = dialogCount > 0 && await dialogLocator.first().isVisible({ timeout }).catch(() => false);
    }
    
    if (!popupVisible) {
      logger.info('[MODAL_HANDLER] No popup detected');
      return false;
    }
    
    logger.info(`[MODAL_HANDLER] Popup detected, action: ${action}`);
    
    // Strategy 1: Look for action button based on action type
    const actionButtons = getActionButtons(page, action, buttonText);
    
    for (const button of actionButtons) {
      try {
        const exists = await button.count();
        if (exists > 0) {
          const isVisible = await button.isVisible({ timeout: T.probe }).catch(() => false);
          if (isVisible) {
            await button.first().click();
            await page.waitForTimeout(PAUSE.long);
            logger.info(`[MODAL_HANDLER] Clicked ${action} button`);
            
            // Verify popup is closed
            if (popupText) {
              const stillVisible = await page.getByText(popupText, { exact: false }).isVisible({ timeout: T.probe }).catch(() => false);
              if (!stillVisible) {
                logger.info('[MODAL_HANDLER] Popup closed successfully');
                return true;
              }
            } else {
              const dialogStillVisible = await page.locator('[role="dialog"]').isVisible({ timeout: T.probe }).catch(() => false);
              if (!dialogStillVisible) {
                logger.info('[MODAL_HANDLER] Popup closed successfully');
                return true;
              }
            }
          }
        }
      } catch (error) {
        continue;
      }
    }
    
    // Strategy 2: Press Escape key
    await page.keyboard.press('Escape');
    await page.waitForTimeout(PAUSE.medium);
    
    const stillVisible = popupText
      ? await page.getByText(popupText, { exact: false }).isVisible({ timeout: T.probe }).catch(() => false)
      : await page.locator('[role="dialog"]').isVisible({ timeout: T.probe }).catch(() => false);
    
    if (!stillVisible) {
      logger.info('[MODAL_HANDLER] Popup closed using Escape key');
      return true;
    }
    
    logger.warn('[MODAL_HANDLER] Popup detected but could not be closed');
    return false;
  } catch (error) {
    logger.warn(`[MODAL_HANDLER] Error handling popup: ${error}`);
    return false;
  }
}

/**
 * Get action buttons based on action type
 */
function getActionButtons(page: Page, action: string, customText?: string): Locator[] {
  const buttons: Locator[] = [];
  
  if (customText) {
    buttons.push(
      page.getByRole("button", { name: new RegExp(customText, "i") }),
      page.locator(`button:has-text("${customText}")`)
    );
  }
  
  switch (action) {
    case 'continue':
      buttons.push(
        page.getByRole("button", { name: /CONTINUE|Continue/i }),
        page.getByRole("button", { name: /OK|Okay|OKAY/i }),
        page.getByRole("button", { name: /Confirm|CONFIRM/i }),
        page.locator('button:has-text("CONTINUE")'),
        page.locator('button:has-text("Continue")')
      );
      break;
    case 'close':
      buttons.push(
        page.getByRole("button", { name: /close|Close/i }),
        page.getByRole("button", { name: /cancel|Cancel/i }),
        page.locator('button[aria-label*="close" i]'),
        page.locator('button:has-text("×")'),
        page.locator('button:has-text("✕")')
      );
      break;
    case 'cancel':
      buttons.push(
        page.getByRole("button", { name: /cancel|Cancel/i }),
        page.getByRole("button", { name: /close|Close/i }),
        page.locator('button:has-text("Cancel")')
      );
      break;
  }
  
  return buttons;
}

/**
 * Optional "Confirm this room?" interstitial after Book Now / Select.
 * B2B detail-page-popup-builder: label text "Continue Booking" (CSS uppercase → CONTINUE BOOKING).
 * May paint late after Book Now — callers should poll (selectRoomAndProceedToReview).
 * Absent → no-op. Never throws.
 */
export async function handleConfirmRoomPopup(page: Page, timeoutMs = T.probeLong): Promise<boolean> {
  try {
    const confirmHeading = page.getByText(/Confirm this room\?/i).first();
    // Source text is "Continue Booking"; UI shows uppercase via class
    const continueBooking = page
      .getByRole('button', { name: /continue booking/i })
      .or(page.locator('button.primaryBtn, .primaryBtn, [class*="primaryBtn"]').filter({ hasText: /continue booking/i }))
      .first();

    const headingVisible = await confirmHeading.isVisible({ timeout: timeoutMs }).catch(() => false);
    if (!headingVisible) {
      if (!(await continueBooking.isVisible({ timeout: Math.min(timeoutMs, T.probe) }).catch(() => false))) {
        return false;
      }
    }

    logger.info('[MODAL_HANDLER] Confirm this room popup detected — clicking CONTINUE BOOKING');

    if (await continueBooking.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await continueBooking.click({ force: true });
      await confirmHeading.waitFor({ state: 'hidden', timeout: T.element }).catch(() => null);
      if (!(await confirmHeading.isVisible({ timeout: T.probeFast }).catch(() => false))) {
        logger.info('[MODAL_HANDLER] CONTINUE BOOKING clicked — popup closed');
        return true;
      }
    }

    const byText = page.getByText(/^Continue Booking$/i).or(page.getByText(/^CONTINUE BOOKING$/i)).first();
    if (await byText.isVisible({ timeout: T.probe }).catch(() => false)) {
      await byText.click({ force: true });
      await page.waitForTimeout(PAUSE.medium);
      logger.info('[MODAL_HANDLER] CONTINUE BOOKING clicked (text fallback)');
      return true;
    }

    logger.warn('[MODAL_HANDLER] Confirm this room visible but CONTINUE BOOKING not clickable');
    return false;
  } catch (error) {
    logger.warn(`[MODAL_HANDLER] handleConfirmRoomPopup (optional): ${error}`);
    return false;
  }
}

/**
 * Q2T "Duplicate Request" modal — title + "Duplicate request exists!" + CANCEL / OKAY.
 * Blocking overlay on createRequest / Add Services; must click OKAY to continue.
 * Returns true if dismissed.
 */
export async function dismissDuplicateRequestModalIfShown(
  page: Page,
  timeoutMs = T.probeLong
): Promise<boolean> {
  try {
    // Evidence (Playwright a11y): title "Duplicate Request" + "Duplicate request exists!" + button "OKAY"
    const existsText = page.getByText(/Duplicate request exists!/i).first();
    const titleText = page.getByText(/^Duplicate Request$/i).first();
    const visible =
      (await existsText.isVisible({ timeout: timeoutMs }).catch(() => false)) ||
      (await titleText.isVisible({ timeout: T.probeFast }).catch(() => false));
    if (!visible) {
      return false;
    }

    logger.info('[MODAL_HANDLER] Duplicate Request modal detected — clicking OKAY');

    // Snapshot: button "OKAY" sibling of CANCEL under same popup (no reliable class)
    const okay = page.getByRole('button', { name: /^OKAY$/i }).first();
    if (!(await okay.isVisible({ timeout: T.probeLong }).catch(() => false))) {
      logger.warn('[MODAL_HANDLER] Duplicate Request visible but OKAY button missing');
      return false;
    }

    await okay.click({ force: true });
    await page
      .getByText(/Duplicate request exists!/i)
      .first()
      .waitFor({ state: 'hidden', timeout: T.element })
      .catch(() => null);

    const still =
      (await existsText.isVisible({ timeout: T.probeFast }).catch(() => false)) ||
      (await titleText.isVisible({ timeout: T.probeFast }).catch(() => false));
    if (still) {
      // Retry once — some builds need a second click
      await okay.click({ force: true }).catch(() => null);
      await page.waitForTimeout(PAUSE.short);
    }

    const gone = !(await page.getByText(/Duplicate request exists!/i).first().isVisible({ timeout: T.probeFast }).catch(() => false));
    if (!gone) {
      logger.warn('[MODAL_HANDLER] Duplicate Request still visible after OKAY');
      return false;
    }
    logger.info('[MODAL_HANDLER] Duplicate Request dismissed via OKAY');
    return true;
  } catch (error) {
    logger.warn(`[MODAL_HANDLER] dismissDuplicateRequestModalIfShown: ${error}`);
    return false;
  }
}

/**
 * Handles confirmation dialogs (e.g., "Are you sure?", "OKAY" buttons)
 * @param page - Playwright page object
 * @param dialogText - Text to identify the dialog (optional)
 */
export async function handleConfirmationDialog(
  page: Page,
  dialogText?: string
): Promise<boolean> {
  try {
    await page.waitForTimeout(PAUSE.medium);
    
    let dialogVisible = false;
    
    if (dialogText) {
      const dialogLocator = page.getByText(dialogText, { exact: false });
      dialogVisible = await dialogLocator.isVisible({ timeout: T.probeLong }).catch(() => false);
    } else {
      // Check for common confirmation dialog indicators
      const okayButton = page.getByRole("button", { name: /OK|Okay|OKAY/i });
      dialogVisible = await okayButton.isVisible({ timeout: T.probeLong }).catch(() => false);
    }
    
    if (!dialogVisible) {
      return false;
    }
    
    logger.info('[MODAL_HANDLER] Confirmation dialog detected');
    
    // Try to click OKAY/OK button
    const okayButtons = [
      page.getByRole("button", { name: /OKAY/i }),
      page.getByRole("button", { name: /OK/i }),
      page.getByRole("button", { name: /Okay/i }),
      page.locator('button:has-text("OKAY")'),
      page.locator('button:has-text("OK")'),
    ];
    
    for (const button of okayButtons) {
      try {
        const exists = await button.count();
        if (exists > 0) {
          const isVisible = await button.isVisible({ timeout: T.probe }).catch(() => false);
          if (isVisible) {
            await button.first().click();
            await page.waitForTimeout(PAUSE.medium);
            logger.info('[MODAL_HANDLER] Clicked OKAY button');
            return true;
          }
        }
      } catch (error) {
        continue;
      }
    }
    
    return false;
  } catch (error) {
    logger.warn(`[MODAL_HANDLER] Error handling confirmation dialog: ${error}`);
    return false;
  }
}

/**
 * Closes any open modal/dialog
 * @param page - Playwright page object
 */
export async function closeModal(page: Page): Promise<boolean> {
  try {
    // Check if any modal is open
    const modal = page.locator('[role="dialog"], .modal, [class*="popup" i]');
    const modalCount = await modal.count();
    
    if (modalCount === 0) {
      return false;
    }
    
    const isVisible = await modal.first().isVisible({ timeout: T.probe }).catch(() => false);
    if (!isVisible) {
      return false;
    }
    
    logger.info('[MODAL_HANDLER] Closing modal');
    
    // Try close button
    const closeButtons = [
      page.getByRole("button", { name: /close|Close/i }),
      page.locator('button[aria-label*="close" i]'),
      page.locator('button:has-text("×")'),
      page.locator('button:has-text("✕")'),
    ];
    
    for (const button of closeButtons) {
      try {
        const exists = await button.count();
        if (exists > 0) {
          const isVisible = await button.isVisible().catch(() => false);
          if (isVisible) {
            await button.first().click();
            await page.waitForTimeout(PAUSE.medium);
            logger.info('[MODAL_HANDLER] Closed modal using close button');
            return true;
          }
        }
      } catch (error) {
        continue;
      }
    }
    
    // Try Escape key
    await page.keyboard.press('Escape');
    await page.waitForTimeout(PAUSE.medium);
    
    const stillVisible = await modal.first().isVisible({ timeout: T.probe }).catch(() => false);
    if (!stillVisible) {
      logger.info('[MODAL_HANDLER] Closed modal using Escape key');
      return true;
    }
    
    return false;
  } catch (error) {
    logger.warn(`[MODAL_HANDLER] Error closing modal: ${error}`);
    return false;
  }
}


