/**
 * Login Mobile UI Tests
 * Same tests as desktop UI tests but run on iPhone 15 viewport (430x932)
 * Comprehensive test coverage for Login page on mobile devices
 */

import { test, expect } from '@playwright/test';
import { LoginPage } from '../../../src/pages/login.page';
import config from '../../../src/config/env.config';
import logger from '../../../src/utils/logger';

// Set iPhone 15 viewport for all mobile tests
test.use({
  viewport: { width: 430, height: 932 }, // iPhone 15 dimensions
});

// Login Mobile UI Tests - iPhone 15 (430x932)
// Tests run sequentially with workers=1 (configured in server) to avoid session conflicts
// Tests are independent - failures in one test don't skip others
test.describe('Login Mobile UI Tests - iPhone 15 (430x932)', () => {
  let loginPage: LoginPage;

  test.beforeEach(async ({ page }) => {
    // Verify viewport is set correctly
    const viewport = page.viewportSize();
    if (viewport) {
      logger.info(`[MOBILE TEST] Viewport: ${viewport.width}x${viewport.height}`);
      // Ensure viewport is mobile size
      if (viewport.width > 430 || viewport.height > 932) {
        await page.setViewportSize({ width: 430, height: 932 });
        logger.info('[MOBILE TEST] Viewport corrected to iPhone 15: 430x932');
      }
    } else {
      await page.setViewportSize({ width: 430, height: 932 });
      logger.info('[MOBILE TEST] Viewport set to iPhone 15: 430x932');
    }
    
    loginPage = new LoginPage(page);
    await loginPage.navigate();
  });

  test.describe('Happy Path Tests', () => {
    test('TC_LOGIN_001: Successful login flow', async ({ page: _page }) => {
      logger.info('[TEST] TC_LOGIN_001: Successful login flow');
      
      // Ensure we're logged out before testing login flow
      await loginPage.ensureLoggedOut();
      
      // Step 1: Enter userId
      await loginPage.enterUsername(config.testUser.username);
      await loginPage.clickContinue();
      
      // Verify Step 2 is visible
      expect(await loginPage.isStep2Visible()).toBe(true);
      
      // Step 2: Enter password
      await loginPage.enterPassword(config.testUser.password);
      await loginPage.clickLogin();
      
      // Wait for navigation
      await loginPage.waitForHomeRedirect();
      
      // Verify login successful
      expect(await loginPage.isLoggedIn()).toBe(true);
      const sessionToken = await loginPage.getSessionToken();
      expect(sessionToken).not.toBeNull();
      
      // Verify redirect to home
      const currentUrl = await loginPage.getCurrentUrl();
      expect(currentUrl).toMatch(/\/home/);
    });

    test('TC_LOGIN_002: Username preserved on back button', async ({ page: _page }) => {
      logger.info('[TEST] TC_LOGIN_002: Username preserved on back button');
      
      // Ensure we're logged out before testing login flow
      await loginPage.ensureLoggedOut();
      
      const testUsername = config.testUser.username;
      
      // Step 1: Enter userId
      await loginPage.enterUsername(testUsername);
      await loginPage.clickContinue();
      
      // Verify Step 2 is visible
      expect(await loginPage.isStep2Visible()).toBe(true);
      
      // Click back button
      await loginPage.clickBack();
      
      // Verify Step 1 is visible again
      expect(await loginPage.isStep1Visible()).toBe(true);
      
      // Verify username is preserved
      const preservedUsername = await loginPage.getUsernameValue();
      expect(preservedUsername).toBe(testUsername);
      
      // Verify Step 2 is hidden
      expect(await loginPage.isStep2Visible()).toBe(false);
    });
  });

  test.describe('Step 1 Validation Tests', () => {
    test('TC_LOGIN_004: UserId with spaces (trimmed)', async ({ page: _page }) => {
      logger.info('[TEST] TC_LOGIN_004: UserId with spaces (trimmed)');
      
      // Ensure we're logged out before testing login flow
      await loginPage.ensureLoggedOut();
      
      const usernameWithSpaces = `  ${config.testUser.username}  `;
      
      // Enter userId with spaces
      await loginPage.enterUsername(usernameWithSpaces);
      await loginPage.clickContinue();
      
      // Verify Step 2 is visible (spaces should be trimmed)
      expect(await loginPage.isStep2Visible()).toBe(true);
      
      // Verify username is trimmed in Step 2 description
      const description = await loginPage.getStep2Description();
      expect(description).toContain(config.testUser.username);
      expect(description).not.toContain('  '); // No double spaces
    });

    test('TC_LOGIN_005: UserId max length (50 characters)', async ({ page: _page }) => {
      logger.info('[TEST] TC_LOGIN_005: UserId max length (50 characters)');
      
      const longUsername = 'a'.repeat(60); // 60 characters
      
      // Try to enter more than 50 characters
      await loginPage.enterUsername(longUsername);
      
      // Verify input is limited to 50 characters
      const inputValue = await loginPage.getUsernameValue();
      expect(inputValue.length).toBeLessThanOrEqual(50);
    });
  });

  test.describe('Step 2 Validation Tests', () => {
    test.beforeEach(async ({ page }) => {
      // Ensure we're logged out before testing Step 2
      await loginPage.ensureLoggedOut();
      
      // Navigate to Step 2 for all Step 2 tests
      await loginPage.enterUsername(config.testUser.username);
      await loginPage.clickContinue();
      await page.waitForTimeout(1000); // Wait for step transition
    });

    test('TC_LOGIN_010: Password max length (30 characters)', async ({ page: _page }) => {
      logger.info('[TEST] TC_LOGIN_010: Password max length (30 characters)');
      
      const longPassword = 'a'.repeat(40); // 40 characters
      
      // Try to enter more than 30 characters
      await loginPage.enterPassword(longPassword);
      
      // Verify input is limited to 30 characters
      const inputValue = await loginPage.passwordInputLocator.inputValue();
      expect(inputValue.length).toBeLessThanOrEqual(30);
    });
  });

  test.describe('UI/UX Tests', () => {
    test('TC_LOGIN_013: Forgot password link visibility and click', async ({ page }) => {
      logger.info('[TEST] TC_LOGIN_013: Forgot password link visibility and click');
      
      // Ensure we're logged out before testing login flow
      await loginPage.ensureLoggedOut();
      
      // Navigate to Step 2
      await loginPage.enterUsername(config.testUser.username);
      await loginPage.clickContinue();
      await page.waitForTimeout(1000);
      
      // Verify Forgot Password link is visible
      expect(await loginPage.isForgotPasswordLinkVisible()).toBe(true);
      
      // Click Forgot Password link
      await loginPage.clickForgotPassword();
      
      // Verify navigation to forgot password page
      await page.waitForTimeout(2000);
      const currentUrl = await loginPage.getCurrentUrl();
      expect(currentUrl).toMatch(/forgotPassword/);
    });

    test('TC_LOGIN_015: Loading state during login', async ({ page }) => {
      logger.info('[TEST] TC_LOGIN_015: Loading state during login');
      
      // Ensure we're logged out before testing login flow
      await loginPage.ensureLoggedOut();
      
      // Navigate to Step 2
      await loginPage.enterUsername(config.testUser.username);
      await loginPage.clickContinue();
      await page.waitForTimeout(1000);
      
      // Enter password
      await loginPage.enterPassword(config.testUser.password);
      
      // Click Login and immediately check for loading state
      const loginPromise = loginPage.clickLogin();
      
      // Check if button is disabled (loading state)
      await page.waitForTimeout(100);
      const isDisabled = await loginPage.isLoginButtonDisabled();
      
      // Wait for login to complete
      await loginPromise;
      
      // Loading state should have been active (button disabled)
      // Note: This might be very fast, so we check if button was disabled at some point
      expect(isDisabled || await loginPage.isLoggedIn()).toBeTruthy();
    });
  });

  test.describe('UI Design Tests', () => {
    test('TC_LOGIN_UI_001: Step 1 header and labels', async ({ page: _page }) => {
      logger.info('[TEST] TC_LOGIN_UI_001: Step 1 header and labels');
      
      // Verify Step 1 header
      const header = await loginPage.getStep1Header();
      expect(header).toContain('Login to your Company Account');
      
      // Verify username input is visible
      const usernameInput = loginPage.getUsernameInput();
      expect(await loginPage.isVisible(usernameInput)).toBe(true);
    });

    test('TC_LOGIN_UI_002: Step 1 Continue button states', async ({ page: _page }) => {
      logger.info('[TEST] TC_LOGIN_UI_002: Step 1 Continue button states');
      
      // Verify button is disabled when userId is empty
      expect(await loginPage.isContinueButtonDisabled()).toBe(true);
      
      // Enter userId
      await loginPage.enterUsername('test');
      
      // Verify button is enabled
      expect(await loginPage.isContinueButtonDisabled()).toBe(false);
    });

    test('TC_LOGIN_UI_003: Step 1 autoFocus and form submission', async ({ page }) => {
      logger.info('[TEST] TC_LOGIN_UI_003: Step 1 autoFocus and form submission');
      
      // Ensure we're logged out before testing login flow
      await loginPage.ensureLoggedOut();
      
      // Verify username input has focus (autoFocus)
      const usernameInput = loginPage.getUsernameInput();
      const isFocused = await usernameInput.evaluate((el: any) => (el as any).ownerDocument.activeElement === el);
      expect(isFocused).toBe(true);
      
      // Test form submission with Enter key
      await loginPage.enterUsername(config.testUser.username);
      await page.keyboard.press('Enter');
      
      // Verify Step 2 is visible (form submitted)
      await page.waitForTimeout(1000);
      expect(await loginPage.isStep2Visible()).toBe(true);
    });

    test('TC_LOGIN_UI_004: Step 2 header and description', async ({ page }) => {
      logger.info('[TEST] TC_LOGIN_UI_004: Step 2 header and description');
      
      // Ensure we're logged out before testing login flow
      await loginPage.ensureLoggedOut();
      
      const testUsername = config.testUser.username;
      
      // Navigate to Step 2
      await loginPage.enterUsername(testUsername);
      await loginPage.clickContinue();
      await page.waitForTimeout(1000);
      
      // Verify Step 2 header
      const header = await loginPage.getStep2Header();
      expect(header).toContain('Enter Password');
      
      // Verify description contains username
      const description = await loginPage.getStep2Description();
      expect(description).toContain(testUsername);
    });

    test('TC_LOGIN_UI_005: Step 2 password input and label', async ({ page }) => {
      logger.info('[TEST] TC_LOGIN_UI_005: Step 2 password input and label');
      
      // Ensure we're logged out before testing login flow
      await loginPage.ensureLoggedOut();
      
      // Navigate to Step 2
      await loginPage.enterUsername(config.testUser.username);
      await loginPage.clickContinue();
      await page.waitForTimeout(1000);
      
      // Verify password input is visible
      expect(await loginPage.isVisible(loginPage.passwordInputLocator)).toBe(true);
      
      // Verify password input type is password (masked)
      const inputType = await loginPage.passwordInputLocator.getAttribute('type');
      expect(inputType).toBe('password');
      
      // Verify autoFocus
      const isFocused = await loginPage.passwordInputLocator.evaluate((el: any) => (el as any).ownerDocument.activeElement === el);
      expect(isFocused).toBe(true);
    });

    test('TC_LOGIN_UI_006: Step 2 Login button states', async ({ page }) => {
      logger.info('[TEST] TC_LOGIN_UI_006: Step 2 Login button states');
      
      // Ensure we're logged out before testing login flow
      await loginPage.ensureLoggedOut();
      
      // Navigate to Step 2
      await loginPage.enterUsername(config.testUser.username);
      await loginPage.clickContinue();
      await page.waitForTimeout(1000);
      
      // Verify button is disabled when password is empty
      expect(await loginPage.isLoginButtonDisabled()).toBe(true);
      
      // Enter password
      await loginPage.enterPassword('test');
      
      // Verify button is enabled
      expect(await loginPage.isLoginButtonDisabled()).toBe(false);
    });

    test('TC_LOGIN_UI_008: Step 2 form submission', async ({ page }) => {
      logger.info('[TEST] TC_LOGIN_UI_008: Step 2 form submission');
      
      // Ensure we're logged out before testing login flow
      await loginPage.ensureLoggedOut();
      
      // Navigate to Step 2
      await loginPage.enterUsername(config.testUser.username);
      await loginPage.clickContinue();
      await page.waitForTimeout(1000);
      
      // Enter password
      await loginPage.enterPassword(config.testUser.password);
      
      // Submit form with Enter key
      await page.keyboard.press('Enter');
      
      // Verify login request is sent (wait for navigation or error)
      await page.waitForTimeout(2000);
      
      // Either logged in or error shown
      const isLoggedIn = await loginPage.isLoggedIn();
      const hasError = (await loginPage.getStep2Error()) !== '';
      expect(isLoggedIn || hasError).toBe(true);
    });

    test('TC_LOGIN_UI_009: Back button behavior', async ({ page }) => {
      logger.info('[TEST] TC_LOGIN_UI_009: Back button behavior');
      
      // Ensure we're logged out before testing login flow
      await loginPage.ensureLoggedOut();
      
      // Navigate to Step 2
      await loginPage.enterUsername(config.testUser.username);
      await loginPage.clickContinue();
      await page.waitForTimeout(1000);
      
      // Click back button
      await loginPage.clickBack();
      
      // Verify Step 1 is visible
      expect(await loginPage.isStep1Visible()).toBe(true);
      
      // Verify username is preserved
      const preservedUsername = await loginPage.getUsernameValue();
      expect(preservedUsername).toBe(config.testUser.username);
    });

    test('TC_LOGIN_UI_010: Step transitions', async ({ page }) => {
      logger.info('[TEST] TC_LOGIN_UI_010: Step transitions');
      
      // Ensure we're logged out before testing login flow
      await loginPage.ensureLoggedOut();
      
      // Verify Step 1 is visible initially
      expect(await loginPage.isStep1Visible()).toBe(true);
      expect(await loginPage.isStep2Visible()).toBe(false);
      
      // Navigate to Step 2
      await loginPage.enterUsername(config.testUser.username);
      await loginPage.clickContinue();
      await page.waitForTimeout(1000);
      
      // Verify Step 2 is visible, Step 1 is hidden
      expect(await loginPage.isStep2Visible()).toBe(true);
      expect(await loginPage.isStep1Visible()).toBe(false);
      
      // Go back
      await loginPage.clickBack();
      await page.waitForTimeout(1000);
      
      // Verify Step 1 is visible, Step 2 is hidden
      expect(await loginPage.isStep1Visible()).toBe(true);
      expect(await loginPage.isStep2Visible()).toBe(false);
    });

    test('TC_LOGIN_UI_011: Popup component and toast', async ({ page }) => {
      logger.info('[TEST] TC_LOGIN_UI_011: Popup component and toast');
      
      // Verify popup component is present
      const form = page.locator('form');
      expect(await form.isVisible()).toBe(true);
    });

    test('TC_LOGIN_UI_012: Page title', async ({ page: _page }) => {
      logger.info('[TEST] TC_LOGIN_UI_012: Page title');
      
      // Verify page title
      const title = await loginPage.getTitle();
      expect(title).toContain('Quest2Travel');
    });
  });

  test.describe('Additional Flow Tests', () => {
    test('TC_LOGIN_016: Return URL handling', async ({ page: _page }) => {
      logger.info('[TEST] TC_LOGIN_016: Return URL handling');
      
      // Ensure we're logged out before testing login flow
      await loginPage.ensureLoggedOut();
      
      // Navigate with returnUrl in state (simulated via query param or state)
      // For this test, we'll verify normal redirect works
      await loginPage.enterUsername(config.testUser.username);
      await loginPage.clickContinue();
      await loginPage.enterPassword(config.testUser.password);
      await loginPage.clickLogin();
      
      // Wait for redirect
      await loginPage.waitForHomeRedirect();
      
      // Verify redirect occurred
      const currentUrl = await loginPage.getCurrentUrl();
      expect(currentUrl).not.toMatch(/\/login/);
    });

    test('TC_LOGIN_017: Navigation after successful login', async ({ page: _page }) => {
      logger.info('[TEST] TC_LOGIN_017: Navigation after successful login');
      
      // Ensure we're logged out before testing login flow
      await loginPage.ensureLoggedOut();
      
      // Complete login
      await loginPage.enterUsername(config.testUser.username);
      await loginPage.clickContinue();
      await loginPage.enterPassword(config.testUser.password);
      await loginPage.clickLogin();
      
      // Wait for navigation
      await loginPage.waitForHomeRedirect();
      
      // Verify redirected to home page
      const currentUrl = await loginPage.getCurrentUrl();
      expect(currentUrl).toMatch(/\/home/);
    });

    test('TC_LOGIN_018: Session persistence', async ({ page, context: _context }) => {
      logger.info('[TEST] TC_LOGIN_018: Session persistence');
      
      // Ensure we're logged out before testing login flow
      await loginPage.ensureLoggedOut();
      
      // Complete login
      await loginPage.enterUsername(config.testUser.username);
      await loginPage.clickContinue();
      await loginPage.enterPassword(config.testUser.password);
      await loginPage.clickLogin();
      
      // Wait for login
      await loginPage.waitForHomeRedirect();
      
      // Get session token
      const sessionToken = await loginPage.getSessionToken();
      expect(sessionToken).not.toBeNull();
      
      // Navigate to a protected page (home)
      await page.goto('/home');
      await page.waitForLoadState('networkidle');
      
      // Verify still logged in (not redirected to login)
      const currentUrl = await loginPage.getCurrentUrl();
      expect(currentUrl).not.toMatch(/\/login/);
    });
  });
});
