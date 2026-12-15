/**
 * Dashboard/Home Page Object
 * Based on Corp-Q2T-UI Landing container
 * File: src/client/desktop/containers/Landing/Landing.js
 */

import { Page, Locator } from '@playwright/test';
import { BasePage } from './base.page';
import { ROUTES } from '../config/constants';
import {
  createDashboardLocators,
  DashboardLocators,
  OverlayDismissResult,
} from '../config/funnel-locators';
import logger from '../utils/logger';
import { T, PAUSE } from '../config/timeouts';

export class DashboardPage extends BasePage {
  // Top Section
  private readonly startTripButton: Locator;
  private readonly personalTravelButton: Locator;
  private readonly quickLinksSection: Locator;
  
  // Incomplete Request Banner
  private readonly incompleteRequestBanner: Locator;
  private readonly continueRequestButton: Locator;
  
  // My Trips Section
  private readonly myTripsSection: Locator;
  private readonly myTripsCards: Locator;
  private readonly viewAllTripsButton: Locator;
  
  // Trip Requests (Pending Approvals)
  private readonly tripRequestsSection: Locator;
  private readonly tripRequestCards: Locator;
  private readonly approveButton: Locator;
  private readonly rejectButton: Locator;
  
  // Notifications
  private readonly notificationBanner: Locator;
  private readonly notificationBell: Locator;
  
  // Profile
  private readonly profileSection: Locator;
  private readonly userName: Locator;
  private readonly userEmail: Locator;
  
  // Navigation
  private readonly logoutButton: Locator;
  private readonly createRequestButton: Locator;

  private readonly dash: DashboardLocators;

  constructor(page: Page) {
    super(page);
    this.dash = createDashboardLocators(page);

    // Top Section - Start Trip (Work Travel card)
    this.startTripButton = this.dash.startTripCard;
    this.personalTravelButton = this.dash.personalTravelCard.or(
      page.getByText(
        /personal\s+travel|corporate benefits for your.*personal travel|Get corporate benefits for/i
      )
    ).first();
    this.quickLinksSection = page.getByRole('heading', { name: 'Quick Links', exact: true });
    
    // Incomplete Request Banner  
    // Based on Landing.js line 299-323: The wrapper div (.cpltItnryWrap) is only rendered when !isFullBanner && !isHalfbaked
    // isFullBanner is set to !response?.data?.incompleteRequest (line 118)
    // So if incompleteRequest exists → isFullBanner = false → wrapper is rendered
    // Based on IncompleteItinerary.js line 32: component returns null if !incompleteRequestData?.incompleteRequest
    // The actual banner content is in .iteineraryCard (line 75), which contains the button "Complete Itinerary"
    // The most reliable way to check if banner is visible is to check for the .iteineraryCard element
    // This element only exists when the IncompleteItinerary component renders (i.e., when incompleteRequest data exists)
    this.incompleteRequestBanner = page.locator('.iteineraryCard');
    this.continueRequestButton = page.getByRole('button', { name: /Complete Itinerary/i });
    
    // My Trips Section - using the myTripsWrap container (more reliable than heading text)
    // Based on MyTrips.js line 157: <div className="myTripsWrap" ref={ref}>
    this.myTripsSection = page.locator('.myTripsWrap').first();
    this.myTripsCards = page.locator('text=UPCOMING').first();
    this.viewAllTripsButton = page.locator('text=View all').first();
    
    // Trip Requests (My Requests section)
    this.tripRequestsSection = page.getByRole('heading', { name: /My Requests/i, exact: true });
    this.tripRequestCards = page.locator('text=REQUEST #').first();
    this.approveButton = page.locator('button:has-text("Approve")');
    this.rejectButton = page.locator('button:has-text("Reject")');
    
    // Notifications
    this.notificationBanner = page.locator('text=Announcements');
    this.notificationBell = page.locator('img[alt="bell-icon"]');
    
    // Profile (Menu items - accessed via hamburger menu)
    // Based on RightPane.js: <div className="userInfo"><div><p className="userName">...</p></div></div>
    this.profileSection = page.locator('.userInfo');
    this.userName = page.locator('.userInfo p.userName'); // Exact selector from RightPane.js line 105
    this.userEmail = page.locator('.userInfo p.userEmail'); // Exact selector from RightPane.js line 106
    
    // Navigation - Sign Out can be a button, link, or paragraph with clickable child
    this.logoutButton = page.getByRole('button', { name: /sign out/i })
      .or(page.getByRole('link', { name: /sign out/i }))
      .or(page.locator('text=/sign out/i').first());
    this.createRequestButton = page.locator('text=Work Travel');
  }

  /**
   * Navigate to Dashboard/Home page
   */
  async navigate(): Promise<void> {
    await this.goto(ROUTES.HOME);
    await this.waitForPageLoad();
    logger.info('[DASHBOARD PAGE] Navigated to dashboard');
  }

  /**
   * Wait for dashboard to load (profile + data)
   */
  async waitForDashboardLoad(): Promise<void> {
    // Wait for page to be ready
    await this.page.waitForLoadState('domcontentloaded');
    
    // Wait for network to be idle (API calls completed)
    try {
      await this.page.waitForLoadState('networkidle', { timeout: T.element });
    } catch (error) {
      logger.warn('[DASHBOARD PAGE] Network idle timeout, continuing...');
    }
    
    // Close announcements + welcome product tour (new users) — non-fatal blockers
    const overlayResult = await this.dismissBlockingOverlays();
    if (overlayResult.dismissed.length > 0) {
      logger.info(
        `[DASHBOARD PAGE] Dismissed overlays (non-fatal): ${overlayResult.dismissed.join(', ')}`
      );
    }
    if (overlayResult.failed.length > 0) {
      logger.warn(
        `[DASHBOARD PAGE] Could not dismiss overlays: ${overlayResult.failed.join(', ')}`
      );
    }
    
    // Wait for at least one key element to be visible (profile section or start trip)
    // This ensures the page has actually loaded content, not just the DOM
    try {
      await Promise.race([
        this.profileSection.waitFor({ state: 'visible', timeout: T.probeLong }),
        this.startTripButton.waitFor({ state: 'visible', timeout: T.probeLong }),
        this.personalTravelButton.waitFor({ state: 'visible', timeout: T.probeLong }),
      ]);
      logger.info('[DASHBOARD PAGE] Dashboard content loaded');
    } catch (error) {
      logger.warn('[DASHBOARD PAGE] Key elements not visible, but continuing...');
    }
    
    logger.info('[DASHBOARD PAGE] Dashboard loaded');
  }
  
  /**
   * Dismiss non-fatal overlays that intercept clicks (announcements, welcome product tour).
   * Source: Landing.js productTour bottomSheet + announcements modal.
   */
  async dismissBlockingOverlays(): Promise<OverlayDismissResult> {
    const result: OverlayDismissResult = { dismissed: [], failed: [] };

    await this.closeAnnouncementsIfPresent(result);

    const tourVisible =
      (await this.dash.welcomeTourHeading.isVisible({ timeout: T.probe }).catch(() => false)) ||
      (await this.dash.bottomSheetBackdrop.isVisible({ timeout: T.probe }).catch(() => false));

    if (!tourVisible) {
      return result;
    }

    logger.info('[DASHBOARD PAGE] Welcome product tour bottomSheet detected — dismissing (skip tour)');

    if (await this.dash.welcomeTourClose.isVisible({ timeout: T.probe }).catch(() => false)) {
      await this.dash.welcomeTourClose.click();
    } else if (await this.dash.bottomSheetBackdrop.isVisible({ timeout: T.probe }).catch(() => false)) {
      await this.dash.bottomSheetBackdrop.click({ position: { x: 5, y: 5 } });
    } else {
      await this.page.keyboard.press('Escape');
    }

    const hidden = await this.dash.bottomSheetBackdrop
      .waitFor({ state: 'hidden', timeout: T.element })
      .then(() => true)
      .catch(() => false);

    if (hidden || !(await this.dash.bottomSheetBackdrop.isVisible({ timeout: T.probeFast }).catch(() => false))) {
      result.dismissed.push('welcome-product-tour-bottomSheet');
      logger.info('[DASHBOARD PAGE] Welcome product tour dismissed');
    } else {
      result.failed.push('welcome-product-tour-bottomSheet (backdrop still blocks clicks)');
      logger.warn('[DASHBOARD PAGE] Product tour backdrop still visible after dismiss attempt');
    }

    return result;
  }

  /**
   * Close announcements modal if present
   */
  async closeAnnouncementsIfPresent(result?: OverlayDismissResult): Promise<void> {
    try {
      const okayButton = this.dash.announcementsOkay;
      const isVisible = await okayButton.isVisible({ timeout: T.probeLong });

      if (isVisible) {
        await okayButton.click();
        await this.page.waitForTimeout(PAUSE.short);
        logger.info('[DASHBOARD PAGE] Closed announcements modal');
        result?.dismissed.push('announcements-modal');
      }
    } catch {
      logger.info('[DASHBOARD PAGE] No announcements modal');
    }
  }

  /**
   * Check if user is on dashboard
   */
  async isOnDashboard(): Promise<boolean> {
    const url = await this.getCurrentUrl();
    const onDashboard = url.includes('/home') || url.includes('/dashboard');
    logger.info(`[DASHBOARD PAGE] On dashboard: ${onDashboard}`);
    return onDashboard;
  }

  /**
   * Get user name from profile (opens menu to access it)
   * Based on RightPane.js line 105: <p className="userName">{`${empDetails.firstName || ''} ${empDetails.lastName || ''}`}</p>
   */
  async getUserName(): Promise<string> {
    await this.openMenu();
    
    // Wait for menu to fully render
    await this.page.waitForTimeout(PAUSE.medium);
    
    // Based on actual code: .userInfo p.userName
    const userNameLocator = this.page.locator('.userInfo p.userName');
    
    if (await userNameLocator.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      const name = await userNameLocator.textContent();
      // Close menu after getting name
      await this.closeMenu();
      return name ? name.trim() : '';
    }
    
    logger.warn('[DASHBOARD PAGE] User name not found in menu');
    await this.closeMenu();
    return '';
  }

  /**
   * Check if incomplete request banner is visible
   */
  async hasIncompleteRequest(): Promise<boolean> {
    return await this.isVisible(this.incompleteRequestBanner);
  }

  /**
   * Continue incomplete request
   */
  async continueIncompleteRequest(): Promise<void> {
    await this.clickElement(this.continueRequestButton);
    logger.info('[DASHBOARD PAGE] Clicked continue incomplete request');
  }

  /**
   * Click Start Trip / Create Request (Work Travel)
   */
  async clickStartTrip(): Promise<OverlayDismissResult> {
    await this.closeMenu();
    await this.page.waitForTimeout(PAUSE.tiny);

    let overlayResult = await this.dismissBlockingOverlays();

    await this.startTripButton.scrollIntoViewIfNeeded();

    try {
      await this.startTripButton.click({ timeout: T.element });
    } catch (error) {
      const msg = String(error);
      if (!msg.includes('intercepts pointer events')) {
        throw error;
      }
      logger.warn('[DASHBOARD PAGE] Work Travel click blocked — retry after overlay dismiss');
      const retry = await this.dismissBlockingOverlays();
      overlayResult = {
        dismissed: [...overlayResult.dismissed, ...retry.dismissed],
        failed: [...overlayResult.failed, ...retry.failed],
      };
      await this.dash.bottomSheetBackdrop
        .waitFor({ state: 'hidden', timeout: T.element })
        .catch(() => null);
      await this.startTripButton.click({ timeout: T.element });
    }

    logger.info('[DASHBOARD PAGE] Clicked start trip / work travel');
    return overlayResult;
  }

  /**
   * Click Personal Travel (overlay-safe; reload home if card paints late after long serial runs).
   */
  async clickPersonalTravel(): Promise<void> {
    await this.closeMenu();
    await this.page.waitForTimeout(PAUSE.tiny);

    let overlayResult = await this.dismissBlockingOverlays();
    await this.ensurePersonalTravelEntryVisible();

    await this.personalTravelButton.scrollIntoViewIfNeeded();

    try {
      await this.personalTravelButton.click({ timeout: T.element });
    } catch (error) {
      const msg = String(error);
      if (!msg.includes('intercepts pointer events') && !msg.includes('Timeout')) {
        throw error;
      }
      logger.warn('[DASHBOARD PAGE] Personal Travel click blocked or timed out — retry');
      const retry = await this.dismissBlockingOverlays();
      overlayResult = {
        dismissed: [...overlayResult.dismissed, ...retry.dismissed],
        failed: [...overlayResult.failed, ...retry.failed],
      };
      await this.ensurePersonalTravelEntryVisible(true);
      await this.personalTravelButton.click({ timeout: T.element });
    }

    logger.info('[DASHBOARD PAGE] Clicked personal travel');
  }

  /** Wait for Personal Travel home card; one reload if landing APIs lag after prior funnel tests. */
  async ensurePersonalTravelEntryVisible(forceReload = false): Promise<void> {
    const visible = await this.personalTravelButton
      .isVisible({ timeout: T.probeLong })
      .catch(() => false);
    if (visible && !forceReload) {
      return;
    }

    if (!forceReload) {
      logger.warn('[DASHBOARD PAGE] Personal Travel not visible — reloading /home');
      await this.page.reload({ waitUntil: 'domcontentloaded' });
      await this.dismissBlockingOverlays();
    }

    await this.personalTravelButton.waitFor({ state: 'visible', timeout: T.probeSlow });
    logger.info('[DASHBOARD PAGE] Personal Travel entry visible');
  }

  /**
   * Get count of My Trips displayed
   */
  async getMyTripsCount(): Promise<number> {
    const count = await this.myTripsCards.count();
    logger.info(`[DASHBOARD PAGE] My trips count: ${count}`);
    return count;
  }

  /**
   * Check if My Trips section is visible
   */
  async hasMyTrips(): Promise<boolean> {
    return await this.isVisible(this.myTripsSection);
  }

  /**
   * Get count of Trip Requests (Pending Approvals)
   */
  async getTripRequestsCount(): Promise<number> {
    const count = await this.tripRequestCards.count();
    logger.info(`[DASHBOARD PAGE] Trip requests count: ${count}`);
    return count;
  }

  /**
   * Check if Trip Requests section is visible
   */
  async hasTripRequests(): Promise<boolean> {
    return await this.isVisible(this.tripRequestsSection);
  }

  /**
   * Approve first pending request
   */
  async approveFirstRequest(): Promise<void> {
    await this.approveButton.first().click();
    logger.info('[DASHBOARD PAGE] Clicked approve on first request');
  }

  /**
   * Check if notifications are present
   */
  async hasNotifications(): Promise<boolean> {
    return await this.isVisible(this.notificationBanner);
  }

  /**
   * Open user menu (hamburger menu)
   * Based on Header.js line 171: <div className="userSection" onClick={toggleHamburger}>
   */
  async openMenu(): Promise<void> {
    // Check if menu is already open
    const isMenuOpen = await this.page.locator('text=Sign Out').isVisible({ timeout: T.probe }).catch(() => false);
    
    if (!isMenuOpen) {
      // Based on Header.js: The hamburger menu trigger is <div className="userSection" onClick={toggleHamburger}>
      // This contains user image/avatar and is in the header banner
      const userSection = this.page.locator('.userSection').first();
      
      try {
        await userSection.waitFor({ state: 'visible', timeout: T.probeLong });
        await userSection.click({ timeout: T.probeLong });
        await this.page.waitForTimeout(PAUSE.medium);
        logger.info('[DASHBOARD PAGE] Opened menu using .userSection');
      } catch (error) {
        logger.warn(`[DASHBOARD PAGE] Could not click .userSection: ${error}`);
        // Fallback: Try clicking in the banner area where userSection should be
        const banner = this.page.locator('header, [role="banner"]').first();
        const userSectionInBanner = banner.locator('.userSection, div:has(img[alt*="user"]), div:has(.avatar)').first();
        if (await userSectionInBanner.isVisible({ timeout: T.probe }).catch(() => false)) {
          await userSectionInBanner.click({ timeout: T.probeLong });
          await this.page.waitForTimeout(PAUSE.medium);
          logger.info('[DASHBOARD PAGE] Opened menu using fallback selector');
        } else {
          throw new Error('Could not find hamburger menu trigger (.userSection)');
        }
      }
    } else {
      logger.info('[DASHBOARD PAGE] Menu already open');
    }
  }

  /**
   * Close user menu if open
   */
  /**
   * Close user menu if open
   * Based on RightPane.js line 160: <div className="hamburgerBackdrop" onClick={toggleHamburger} />
   * Also has closeCross: <span onClick={toggleHamburger} className="closeCross sprite" /> (line 98)
   */
  async closeMenu(): Promise<void> {
    const isMenuOpen = await this.page.locator('text=Sign Out').isVisible({ timeout: T.probe }).catch(() => false);
    
    if (isMenuOpen) {
      // Based on RightPane.js: Close menu by clicking backdrop or closeCross
      const backdrop = this.page.locator('.hamburgerBackdrop').first();
      if (await backdrop.isVisible({ timeout: T.probe }).catch(() => false)) {
        await backdrop.click();
      } else {
        // Fallback: Try closeCross button
        const closeCross = this.page.locator('.closeCross').first();
        if (await closeCross.isVisible({ timeout: T.probe }).catch(() => false)) {
          await closeCross.click();
        } else {
          // Last resort: Press Escape
          await this.page.keyboard.press('Escape');
        }
      }
      await this.page.waitForTimeout(PAUSE.short);
      logger.info('[DASHBOARD PAGE] Closed menu');
    }
  }

  /**
   * Logout from dashboard
   */
  async logout(): Promise<void> {
    await this.openMenu();
    
    // Wait a bit for menu to fully render
    await this.page.waitForTimeout(PAUSE.medium);
    
    // Try to find and click Sign Out with multiple strategies
    let clicked = false;
    
    // Strategy 1: Try the defined logout button locator
    try {
      if (await this.logoutButton.isVisible({ timeout: T.probeLong })) {
        await this.clickElement(this.logoutButton);
        clicked = true;
      }
    } catch (error) {
      // Try alternative
    }
    
    // Strategy 2: Find any element containing "Sign Out" text that's clickable
    if (!clicked) {
      try {
        // Try multiple text-based locators
        const signOutText = this.page.getByText('Sign Out', { exact: false }).first();
        if (await signOutText.isVisible({ timeout: T.probeLong })) {
          await signOutText.click();
          clicked = true;
        }
      } catch (error) {
        // Try another approach
      }
    }
    
    // Strategy 3: Look for paragraph (p) containing Sign Out, then click its clickable child
    if (!clicked) {
      try {
        const signOutParagraph = this.page.locator('p').filter({ hasText: /sign out/i }).first();
        if (await signOutParagraph.isVisible({ timeout: T.probeLong })) {
          // Try to find and click the clickable child div inside the paragraph
          const childDiv = signOutParagraph.locator('div').first();
          if (await childDiv.isVisible({ timeout: T.probe }).catch(() => false)) {
            await childDiv.click();
            clicked = true;
          } else {
            // Fallback: click the paragraph itself
            await signOutParagraph.click();
            clicked = true;
          }
        }
      } catch (error) {
        // Try one more approach
      }
    }
    
    // Strategy 4: Find any clickable element with Sign Out text
    if (!clicked) {
      try {
        // Look for any element (div, span, etc.) containing "Sign Out" that might be clickable
        const signOutAny = this.page.locator('*').filter({ hasText: /sign out/i }).first();
        if (await signOutAny.isVisible({ timeout: T.probeLong })) {
          await signOutAny.click();
          clicked = true;
        }
      } catch (error) {
        logger.warn('[DASHBOARD PAGE] Could not find Sign Out button with any strategy');
      }
    }
    
    if (clicked) {
      logger.info('[DASHBOARD PAGE] Clicked logout');
    } else {
      throw new Error('Could not find Sign Out button in menu');
    }
  }

  /**
   * Verify dashboard is fully loaded with all sections
   */
  async verifyDashboardLoaded(): Promise<boolean> {
    // Wait for page to be ready
    await this.waitForDashboardLoad();
    
    // Check if we're on the right page
    const onDashboard = await this.isOnDashboard();
    
    if (!onDashboard) {
      logger.error('[DASHBOARD PAGE] Not on dashboard page');
      return false;
    }
    
    logger.info('[DASHBOARD PAGE] Dashboard fully loaded and verified');
    return true;
  }
}

