/**
 * Base Page Object
 * Common methods for all page objects
 */

import { Page, Locator } from '@playwright/test';
import logger from '../utils/logger';
import { T, PAUSE } from '../config/timeouts';

export class BasePage {
  protected page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  /**
   * Navigate to a specific URL
   */
  async goto(url: string): Promise<void> {
    logger.info(`[NAVIGATION] Navigating to: ${url}`);
    await this.page.goto(url);
  }

  /**
   * Wait for page load
   */
  async waitForPageLoad(): Promise<void> {
    await this.page.waitForLoadState('domcontentloaded');
    await this.page.waitForLoadState('networkidle');
  }

  /**
   * Get page title
   */
  async getTitle(): Promise<string> {
    return await this.page.title();
  }

  /**
   * Get current URL
   */
  async getCurrentUrl(): Promise<string> {
    return this.page.url();
  }

  /**
   * Wait for element to be visible
   */
  async waitForElement(locator: Locator, timeout: number = T.element): Promise<void> {
    await locator.waitFor({ state: 'visible', timeout });
  }

  /**
   * Fill input field
   */
  async fillInput(locator: Locator, value: string): Promise<void> {
    // Wait for element to be visible and enabled before interacting
    await locator.waitFor({ state: 'visible', timeout: T.element });
    await locator.waitFor({ state: 'attached', timeout: T.element });
    await locator.clear({ timeout: T.element });
    await locator.fill(value, { timeout: T.element });
    logger.info(`[INPUT] Filled input with value: ${value}`);
  }

  /**
   * Click element
   */
  async clickElement(locator: Locator): Promise<void> {
    // Wait for element to be visible and enabled before clicking
    await locator.waitFor({ state: 'visible', timeout: T.element });
    await locator.waitFor({ state: 'attached', timeout: T.element });
    await locator.click({ timeout: T.element });
    logger.info(`[CLICK] Clicked element`);
  }

  /**
   * Get element text
   */
  async getText(locator: Locator): Promise<string> {
    return await locator.textContent() || '';
  }

  /**
   * Check if element is visible
   */
  async isVisible(locator: Locator): Promise<boolean> {
    try {
      return await locator.isVisible({ timeout: T.probeLong });
    } catch (error) {
      return false;
    }
  }

  /**
   * Check if element is enabled
   */
  async isEnabled(locator: Locator): Promise<boolean> {
    try {
      await locator.waitFor({ state: 'attached', timeout: T.probeLong });
      return await locator.isEnabled({ timeout: T.probeLong });
    } catch (error) {
      logger.warn(`[ENABLED CHECK] Element not found or timeout: ${error}`);
      return false;
    }
  }

  /**
   * Wait for navigation
   */
  async waitForNavigation(): Promise<void> {
    await this.page.waitForLoadState('networkidle');
  }

  /**
   * Get cookies
   */
  async getCookies() {
    return await this.page.context().cookies();
  }

  /**
   * Get specific cookie by name
   */
  async getCookie(name: string): Promise<string | null> {
    const cookies = await this.getCookies();
    const cookie = cookies.find(c => c.name === name);
    return cookie?.value || null;
  }

  /**
   * Take screenshot
   */
  async takeScreenshot(name: string): Promise<void> {
    await this.page.screenshot({ path: `screenshots/${name}.png`, fullPage: true });
    logger.info(`[SCREENSHOT] Saved: ${name}.png`);
  }

  /**
   * Multi-strategy selector - tries multiple selectors until one works
   * Useful for handling dynamic or unreliable selectors
   * @param selectors - Array of locator strategies to try
   * @param options - Options for selection
   * @returns The first working locator or null if none found
   */
  async findElementWithStrategies(
    selectors: Locator[],
    options: {
      timeout?: number;
      visible?: boolean;
      enabled?: boolean;
    } = {}
  ): Promise<Locator | null> {
    const { timeout = T.probeLong, visible = true, enabled = false } = options;

    for (const selector of selectors) {
      try {
        const count = await selector.count();
        if (count > 0) {
          const isVisible = visible ? await selector.first().isVisible({ timeout }).catch(() => false) : true;
          
          if (isVisible) {
            if (enabled) {
              const isEnabled = await selector.first().isEnabled().catch(() => false);
              if (!isEnabled) {
                continue;
              }
            }
            
            logger.info(`[SELECTOR] Found element using strategy (count: ${count})`);
            return selector.first();
          }
        }
      } catch (error) {
        // Continue to next strategy
        continue;
      }
    }

    logger.warn('[SELECTOR] No working selector found after trying all strategies');
    return null;
  }

  /**
   * Click element with multiple strategies (fallback approach)
   * Tries multiple selectors until one successfully clicks
   * @param selectors - Array of locator strategies to try
   * @param options - Click options
   * @returns true if click succeeded, false otherwise
   */
  async clickWithStrategies(
    selectors: Locator[],
    options: {
      timeout?: number;
      skipDisabled?: boolean;
    } = {}
  ): Promise<boolean> {
    const { timeout = T.probeLong, skipDisabled = true } = options;

    for (const selector of selectors) {
      try {
        const count = await selector.count();
        if (count === 0) {
          continue;
        }

        const element = selector.first();
        const isVisible = await element.isVisible({ timeout }).catch(() => false);
        
        if (!isVisible) {
          continue;
        }

        // Check if disabled
        if (skipDisabled) {
          const isDisabled = await element.getAttribute('aria-disabled').catch(() => null) === 'true'
            || await element.getAttribute('disabled').catch(() => null) !== null;
          
          if (isDisabled) {
            logger.info('[SELECTOR] Element is disabled, trying next strategy');
            continue;
          }
        }

        await element.click({ timeout });
        await this.page.waitForTimeout(PAUSE.short);
        logger.info('[SELECTOR] Successfully clicked element using strategy');
        return true;
      } catch (error) {
        // Continue to next strategy
        continue;
      }
    }

    logger.warn('[SELECTOR] Could not click element with any strategy');
    return false;
  }

  /**
   * Select first available item from a list (with fallback strategies)
   * Useful for selecting hotels, flights, etc. from search results
   * @param containerSelector - Selector for the container
   * @param itemSelectors - Array of selectors to identify items within container
   * @param options - Selection options
   * @returns The selected locator or null
   */
  async selectFirstAvailableItem(
    containerSelector: Locator,
    itemSelectors: Locator[],
    options: {
      maxItemsToTry?: number;
      skipDisabled?: boolean;
      verifyNavigation?: (url: string) => boolean;
    } = {}
  ): Promise<Locator | null> {
    const { maxItemsToTry = 4, skipDisabled = true, verifyNavigation } = options;

    // Wait for container to be visible
    try {
      await containerSelector.first().waitFor({ state: 'visible', timeout: T.element });
    } catch (error) {
      logger.warn('[SELECTOR] Container not visible, waiting for networkidle');
      await this.page.waitForLoadState('networkidle');
      await this.page.waitForTimeout(PAUSE.long);
    }

    // Try each item selector strategy
    for (const itemSelector of itemSelectors) {
      try {
        const count = await itemSelector.count();
        if (count === 0) {
          continue;
        }

        logger.info(`[SELECTOR] Found ${count} items, trying to select first available`);

        // Try up to maxItemsToTry items
        for (let i = 0; i < Math.min(count, maxItemsToTry); i++) {
          const item = itemSelector.nth(i);
          const isVisible = await item.isVisible().catch(() => false);

          if (!isVisible) {
            continue;
          }

          // Check if disabled
          if (skipDisabled) {
            const isDisabled = await item.getAttribute('aria-disabled').catch(() => null) === 'true'
              || await item.getAttribute('disabled').catch(() => null) !== null;

            if (isDisabled) {
              logger.info(`[SELECTOR] Item ${i + 1} is disabled, trying next`);
              continue;
            }
          }

          try {
            await item.click({ timeout: T.probeLong });
            await this.page.waitForTimeout(PAUSE.long);

            // Verify navigation if callback provided
            if (verifyNavigation) {
              const currentUrl = this.page.url();
              if (verifyNavigation(currentUrl)) {
                logger.info(`[SELECTOR] Successfully selected item ${i + 1}`);
                return item;
              }
            } else {
              logger.info(`[SELECTOR] Successfully clicked item ${i + 1}`);
              return item;
            }
          } catch (clickError) {
            logger.warn(`[SELECTOR] Could not click item ${i + 1}, trying next`);
            continue;
          }
        }
      } catch (error) {
        continue;
      }
    }

    logger.warn('[SELECTOR] Could not find any selectable item');
    return null;
  }
}

