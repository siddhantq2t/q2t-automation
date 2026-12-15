/**
 * Login Page Object
 * Handles all interactions with the Q2T Login Page
 */

import { Page, Locator } from '@playwright/test';
import { BasePage } from './base.page';
import { ROUTES, COOKIES } from '../config/constants';
import logger from '../utils/logger';
import { T, PAUSE } from '../config/timeouts';

export class LoginPage extends BasePage {
  // Locators - Step 1 (Username)
  private readonly usernameInput: Locator;
  private readonly continueButton: Locator;
  private readonly step1Header: Locator;
  private readonly step1Error: Locator;
  
  // Locators - Step 2 (Password)
  private readonly passwordInput: Locator;
  private readonly loginButton: Locator;
  private readonly step2Header: Locator;
  private readonly step2Description: Locator;
  private readonly step2Error: Locator;
  private readonly forgotPasswordLink: Locator;
  
  // Common locators
  private readonly backButton: Locator;
  private readonly loadingSpinner: Locator;
  private readonly popup: Locator;

  constructor(page: Page) {
    super(page);

    // Step 1 locators - More specific selectors based on actual UI code
    this.usernameInput = page.locator('input[name="username"][type="text"]').first();
    this.continueButton = page.locator('button:has-text("CONTINUE"), button:has-text("Continue"), button[type="submit"]').first();
    this.step1Header = page.locator('h2').filter({ hasText: /Login to your Company Account/i }).first();
    this.step1Error = page.locator('p.errorText, .errorField, [class*="error"]').first();
    
    // Step 2 locators
    this.passwordInput = page.locator('input[name="password"][type="password"]').first();
    this.loginButton = page.locator('button:has-text("LOGIN"), button:has-text("Login"), button[type="submit"]').first();
    this.step2Header = page.locator('h2').filter({ hasText: /Enter Password/i }).first();
    this.step2Description = page.locator('p.setPwdDesc, p:has-text("Enter the password for")').first();
    this.step2Error = page.locator('p.errorText, .errorField, [class*="error"]').first();
    this.forgotPasswordLink = page.locator('a:has-text("FORGOT PASSWORD"), a:has-text("Forgot Password"), span.latoBold:has-text("FORGOT PASSWORD")').first();
    
    // Common locators
    this.backButton = page.locator('button[aria-label*="back"], button:has-text("Back"), [class*="back"]').first();
    this.loadingSpinner = page.locator('[class*="loading"], [class*="spinner"], button[disabled]').first();
    this.popup = page.locator('.popup, [class*="Popup"], [class*="popup"]').first();
  }
  
  // Expose passwordInput for test access
  get passwordInputLocator(): Locator {
    return this.passwordInput;
  }

  // Expose usernameInput for test access
  getUsernameInput(): Locator {
    return this.usernameInput;
  }

  /**
   * Navigate to Login page
   */
  async navigate(): Promise<void> {
    await this.goto(ROUTES.LOGIN);
    await this.waitForPageLoad();
    // Wait for login form to be visible (either step 1 or step 2)
    try {
      await this.page.waitForSelector('input[name="username"], input[name="password"]', { timeout: T.element });
    } catch (error) {
      logger.warn('[LOGIN PAGE] Login form not immediately visible, continuing...');
    }
    logger.info('[LOGIN PAGE] Navigated to login page');
  }

  /**
   * Enter username/email
   */
  async enterUsername(username: string): Promise<void> {
    await this.fillInput(this.usernameInput, username);
    logger.info(`[LOGIN PAGE] Entered username: ${username}`);
  }

  /**
   * Enter password
   */
  async enterPassword(password: string): Promise<void> {
    await this.fillInput(this.passwordInput, password);
    logger.info('[LOGIN PAGE] Entered password');
  }

  /**
   * Click Continue button (Step 1)
   */
  async clickContinue(): Promise<void> {
    await this.clickElement(this.continueButton);
    await this.page.waitForTimeout(PAUSE.short); // Wait for step transition
    logger.info('[LOGIN PAGE] Clicked Continue button');
  }
  
  /**
   * Click Back button
   */
  async clickBack(): Promise<void> {
    await this.clickElement(this.backButton);
    await this.page.waitForTimeout(PAUSE.short); // Wait for step transition
    logger.info('[LOGIN PAGE] Clicked Back button');
  }
  
  /**
   * Check if Step 1 is visible
   */
  async isStep1Visible(): Promise<boolean> {
    return await this.isVisible(this.step1Header);
  }
  
  /**
   * Check if Step 2 is visible
   */
  async isStep2Visible(): Promise<boolean> {
    return await this.isVisible(this.step2Header);
  }
  
  /**
   * Get Step 1 header text
   */
  async getStep1Header(): Promise<string> {
    try {
      await this.step1Header.waitFor({ state: 'visible', timeout: T.probeLong });
      return await this.getText(this.step1Header);
    } catch (error) {
      // Try alternative selector
      const altHeader = this.page.locator('h2').first();
      if (await this.isVisible(altHeader)) {
        return await this.getText(altHeader);
      }
      return '';
    }
  }
  
  /**
   * Get Step 2 header text
   */
  async getStep2Header(): Promise<string> {
    if (await this.isVisible(this.step2Header)) {
      return await this.getText(this.step2Header);
    }
    return '';
  }
  
  /**
   * Get Step 2 description text
   */
  async getStep2Description(): Promise<string> {
    if (await this.isVisible(this.step2Description)) {
      return await this.getText(this.step2Description);
    }
    return '';
  }
  
  /**
   * Get username value (to verify preservation)
   */
  async getUsernameValue(): Promise<string> {
    return await this.usernameInput.inputValue();
  }
  
  /**
   * Check if Continue button is disabled
   */
  async isContinueButtonDisabled(): Promise<boolean> {
    return !(await this.isEnabled(this.continueButton));
  }
  
  /**
   * Check if Login button is disabled
   */
  async isLoginButtonDisabled(): Promise<boolean> {
    return !(await this.isEnabled(this.loginButton));
  }
  
  /**
   * Check if loading state is active
   */
  async isLoading(): Promise<boolean> {
    const button = this.loginButton;
    const isDisabled = await button.getAttribute('disabled') !== null;
    const classAttr = await button.getAttribute('class');
    const hasLoadingClass = classAttr ? classAttr.includes('loading') : false;
    return isDisabled && hasLoadingClass;
  }
  
  /**
   * Get Step 1 error message
   */
  async getStep1Error(): Promise<string> {
    if (await this.isVisible(this.step1Error)) {
      return await this.getText(this.step1Error);
    }
    return '';
  }
  
  /**
   * Get Step 2 error message
   */
  async getStep2Error(): Promise<string> {
    if (await this.isVisible(this.step2Error)) {
      return await this.getText(this.step2Error);
    }
    return '';
  }
  
  /**
   * Check if password input has error styling
   */
  async hasPasswordErrorStyling(): Promise<boolean> {
    const classAttr = await this.passwordInput.getAttribute('class') || '';
    return classAttr.includes('errorField') || classAttr.includes('error');
  }
  
  /**
   * Check if Forgot Password link is visible
   */
  async isForgotPasswordLinkVisible(): Promise<boolean> {
    return await this.isVisible(this.forgotPasswordLink);
  }
  
  /**
   * Click Next button (for 2-step authentication) - Legacy method
   */
  async clickNext(): Promise<void> {
    await this.clickContinue();
  }

  /**
   * Click Login button
   */
  async clickLogin(): Promise<void> {
    await this.clickElement(this.loginButton);
    logger.info('[LOGIN PAGE] Clicked Login button');
  }

  /**
   * Click Forgot Password link
   */
  async clickForgotPassword(): Promise<void> {
    await this.clickElement(this.forgotPasswordLink);
    logger.info('[LOGIN PAGE] Clicked Forgot Password');
  }

  /**
   * Get error message (legacy method - uses step2Error)
   */
  async getErrorMessage(): Promise<string> {
    return await this.getStep2Error();
  }

  /**
   * Check if error is displayed (legacy method)
   */
  async isErrorDisplayed(): Promise<boolean> {
    return await this.isVisible(this.step2Error);
  }

  /**
   * Complete login flow (username + password)
   */
  async login(username: string, password: string): Promise<void> {
    logger.info('[LOGIN PAGE] Starting login flow');
    await this.enterUsername(username);
    await this.enterPassword(password);
    await this.clickLogin();
    await this.waitForNavigation();
    logger.info('[LOGIN PAGE] Login flow completed');
  }

  /**
   * Complete 2-step login flow (username -> next -> password)
   */
  async loginTwoStep(username: string, password: string): Promise<void> {
    logger.info('[LOGIN PAGE] Starting 2-step login flow');
    await this.enterUsername(username);
    await this.clickNext();
    await this.page.waitForTimeout(PAUSE.medium); // Wait for password field
    await this.enterPassword(password);
    await this.clickLogin();
    
    // Wait a bit for any error messages to appear
    await this.page.waitForTimeout(PAUSE.long);
    
    // Check for IP blocking or other error messages
    const errorMessage = await this.getErrorMessage();
    if (errorMessage) {
      if (errorMessage.toLowerCase().includes('ip blocked') || errorMessage.toLowerCase().includes('blocked')) {
        throw new Error(`IP blocked due to multiple failed login attempts. Please try after some time or use a different environment. Error: ${errorMessage}`);
      }
      if (errorMessage.toLowerCase().includes('failed') || errorMessage.toLowerCase().includes('invalid')) {
        throw new Error(`Login failed: ${errorMessage}`);
      }
    }
    
    await this.waitForNavigation();
    logger.info('[LOGIN PAGE] 2-step login flow completed');
  }

  /**
   * Enter OTP (for OTP verification flow - if needed)
   */
  async enterOtp(otp: string): Promise<void> {
    const otpInput = this.page.locator('input[name="otp"], input[placeholder*="OTP"]').first();
    await this.fillInput(otpInput, otp);
    logger.info('[LOGIN PAGE] Entered OTP');
  }

  /**
   * Click Verify OTP button (for OTP verification flow - if needed)
   */
  async clickVerifyOtp(): Promise<void> {
    const verifyButton = this.page.locator('button:has-text("Verify"), button:has-text("VERIFY")').first();
    await this.clickElement(verifyButton);
    logger.info('[LOGIN PAGE] Clicked Verify OTP');
  }

  /**
   * Click Resend OTP (for OTP verification flow - if needed)
   */
  async clickResendOtp(): Promise<void> {
    const resendButton = this.page.locator('button:has-text("Resend"), a:has-text("Resend")').first();
    await this.clickElement(resendButton);
    logger.info('[LOGIN PAGE] Clicked Resend OTP');
  }

  /**
   * Verify successful login by checking session token cookie
   */
  async isLoggedIn(): Promise<boolean> {
    const sessionToken = await this.getCookie(COOKIES.SESSION_TOKEN);
    const isLoggedIn = sessionToken !== null;
    logger.info(`[LOGIN PAGE] Login status: ${isLoggedIn ? 'Logged In' : 'Not Logged In'}`);
    return isLoggedIn;
  }

  /**
   * Get session token
   */
  async getSessionToken(): Promise<string | null> {
    return await this.getCookie(COOKIES.SESSION_TOKEN);
  }

  /**
   * Clear session by deleting Session-Token cookie
   * This logs out the user
   */
  async clearSession(): Promise<void> {
    await this.page.context().clearCookies();
    logger.info('[LOGIN PAGE] Session cleared - user logged out');
  }

  /**
   * Smart logout - only clears session if user is logged in
   * Use this when you need to test login flow but might already be logged in
   * Always navigates to login page to ensure we're on the right page for tests
   */
  async ensureLoggedOut(): Promise<void> {
    const isLoggedIn = await this.isLoggedIn();
    if (isLoggedIn) {
      logger.info('[LOGIN PAGE] User is logged in, clearing session...');
      await this.clearSession();
      await this.navigate(); // Navigate to login page after logout
      logger.info('[LOGIN PAGE] Session cleared and navigated to login page');
    } else {
      logger.info('[LOGIN PAGE] User is already logged out, navigating to login page');
      await this.navigate(); // Navigate to login page even if already logged out
    }
  }

  /**
   * Wait for redirect to home page after login
   */
  async waitForHomeRedirect(): Promise<void> {
    try {
      // Wait for URL to change from login page - redirects to /home/ or /home
      await this.page.waitForURL(
        (url) => {
          const pathname = url.pathname;
          // Accept /home, /home/, or root /
          return !pathname.includes('/login') && (pathname.includes('/home') || pathname === '/');
        },
        { timeout: T.element }
      );
      
      // Wait for page to be fully loaded
      await this.page.waitForLoadState('networkidle', { timeout: T.element });
      
      logger.info(`[LOGIN PAGE] Redirected to: ${this.page.url()}`);
    } catch (error) {
      // If URL wait fails, check if we're logged in (session token exists)
      const isLoggedIn = await this.isLoggedIn();
      const currentUrl = this.page.url();
      
      if (isLoggedIn) {
        logger.info(`[LOGIN PAGE] Login successful. Current URL: ${currentUrl}`);
        // Still consider it successful if we have a session token
        return;
      }
      
      // Re-throw if we're not logged in
      throw new Error(`Login redirect failed. Current URL: ${currentUrl}, Logged in: ${isLoggedIn}`);
    }
  }
}

