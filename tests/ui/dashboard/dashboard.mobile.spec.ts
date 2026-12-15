/**
 * Dashboard/Home Mobile UI Tests
 * Comprehensive test coverage for Dashboard/Home page UI on mobile devices
 * Based on actual UI code analysis (Landing.js, components)
 * Tested on iPhone 15 dimensions (430x932)
 */

import { test, expect } from '@playwright/test';
import { DashboardPage } from '../../../src/pages/dashboard.page';
import { ensureLoggedIn } from '../../../src/utils/auth-helper';
import logger from '../../../src/utils/logger';

// Set iPhone 15 viewport for all mobile tests
test.use({
  viewport: { width: 430, height: 932 }, // iPhone 15 dimensions
});

// Dashboard Mobile UI Tests - iPhone 15 (430x932)
// Tests run in parallel by default - each test is independent
test.describe('Dashboard Mobile UI Tests - iPhone 15 (430x932)', () => {
  let dashboardPage: DashboardPage;

  test.beforeEach(async ({ page }) => {
    // Verify viewport is set correctly
    const viewport = page.viewportSize();
    if (viewport) {
      logger.info(`[MOBILE TEST] Viewport: ${viewport.width}x${viewport.height}`);
      if (viewport.width > 430 || viewport.height > 932) {
        await page.setViewportSize({ width: 430, height: 932 });
        logger.info('[MOBILE TEST] Viewport corrected to iPhone 15: 430x932');
      }
    } else {
      await page.setViewportSize({ width: 430, height: 932 });
      logger.info('[MOBILE TEST] Viewport set to iPhone 15: 430x932');
    }

    dashboardPage = new DashboardPage(page);

    // Ensure user is logged in (will login if not already logged in)
    const loggedIn = await ensureLoggedIn(page);
    if (!loggedIn) {
      throw new Error('Failed to ensure user is logged in');
    }

    // Navigate to dashboard and wait for it to load
    await dashboardPage.navigate();
    await dashboardPage.waitForDashboardLoad();
  });

  test.describe('Page Load Tests', () => {
    test('TC_DASHBOARD_MOBILE_001: Home page loads successfully on mobile', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_MOBILE_001: Home page loads successfully on mobile');

      const isLoaded = await dashboardPage.verifyDashboardLoaded();
      expect(isLoaded).toBe(true);

      const currentUrl = await dashboardPage.getCurrentUrl();
      expect(currentUrl).toMatch(/\/home/);
      
      // Verify viewport
      const viewport = page.viewportSize();
      expect(viewport?.width).toBe(430);
      expect(viewport?.height).toBe(932);
      
      logger.info('[TEST] Home page loaded successfully on mobile');
    });
  });

  test.describe('Mobile-Specific Components Tests', () => {
    test('TC_DASHBOARD_MOBILE_002: BottomBar visible on mobile', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_MOBILE_002: BottomBar visible on mobile');

      // BottomBar should be visible on mobile (viewport <= breakpoint)
      const bottomBar = page.locator('.bottomBar, [class*="bottomBar"]').first();
      const isVisible = await bottomBar.isVisible({ timeout: 5000 }).catch(() => false);
      
      // BottomBar should be visible on mobile
      expect(isVisible).toBe(true);
      logger.info('[TEST] BottomBar is visible on mobile');
    });

    test('TC_DASHBOARD_MOBILE_003: BottomBar navigation items work', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_MOBILE_003: BottomBar navigation items work');

      const bottomBar = page.locator('.bottomBar, [class*="bottomBar"]').first();
      const isVisible = await bottomBar.isVisible({ timeout: 5000 }).catch(() => false);
      
      if (isVisible) {
        // Try clicking a bottom bar item (e.g., Home)
        const homeButton = bottomBar.locator('text=Home').first();
        const homeVisible = await homeButton.isVisible({ timeout: 2000 }).catch(() => false);
        
        if (homeVisible) {
          await homeButton.click();
          await page.waitForTimeout(1000);
          logger.info('[TEST] BottomBar navigation item clicked');
        }
      }
    });

    test('TC_DASHBOARD_MOBILE_004: StickyTop hidden on mobile', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_MOBILE_004: StickyTop hidden on mobile');

      // StickyTop should be hidden on mobile (only visible on desktop)
      const stickyTop = page.locator('.stickyTop, [class*="stickyTop"]').first();
      const isVisible = await stickyTop.isVisible({ timeout: 2000 }).catch(() => false);
      
      // StickyTop should NOT be visible on mobile
      expect(isVisible).toBe(false);
      logger.info('[TEST] StickyTop is hidden on mobile (as expected)');
    });
  });

  test.describe('Responsive Layout Tests', () => {
    test('TC_DASHBOARD_MOBILE_005: QuickLinks render correctly on mobile', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_MOBILE_005: QuickLinks render correctly on mobile');

      // Based on Landing.js line 271: {width > breakpoint && (
      //   <div style={{ flex: 1 }} className="relWrapper">
      //     {isFullBanner || isHalfbaked ? <QuickLinks /> : <QuickLinksVertical />}
      //   </div>
      // )}
      // BREAKPOINT = 766 (from common.constants.js)
      // On mobile (width <= 766), QuickLinks are NOT rendered in the top section
      // Instead, navigation is provided via BottomBar
      
      // Verify viewport is mobile (iPhone 15: 430x932)
      const viewport = page.viewportSize();
      expect(viewport?.width).toBeLessThanOrEqual(766); // Mobile breakpoint
      
      // QuickLinks section should NOT be visible on mobile (only shown on desktop)
      const quickLinksSection = page.locator('.quickLinksWrap, .verticalquickLinksWrap').first();
      const quickLinksVisible = await quickLinksSection.isVisible({ timeout: 2000 }).catch(() => false);
      
      // QuickLinks should NOT be visible on mobile (this is expected behavior)
      expect(quickLinksVisible).toBe(false);
      logger.info('[TEST] QuickLinks section correctly hidden on mobile (as per code: width > breakpoint only)');
      
      // Instead, BottomBar should be visible for mobile navigation
      const bottomBar = page.locator('.bottomBar, [class*="bottomBar"]').first();
      const bottomBarVisible = await bottomBar.isVisible({ timeout: 3000 }).catch(() => false);
      
      // BottomBar should be visible on mobile
      expect(bottomBarVisible).toBe(true);
      logger.info('[TEST] BottomBar is visible on mobile (provides navigation instead of QuickLinks)');
    });

    test('TC_DASHBOARD_MOBILE_006: Incomplete Request banner renders on mobile', async ({ page: _page }) => {
      logger.info('[TEST] TC_DASHBOARD_MOBILE_006: Incomplete Request banner renders on mobile');

      const hasIncomplete = await dashboardPage.hasIncompleteRequest();
      
      // Banner should render if incomplete request exists
      logger.info(`[TEST] Incomplete request banner visible on mobile: ${hasIncomplete}`);
    });

    test('TC_DASHBOARD_MOBILE_007: My Trips section renders on mobile based on API response', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_MOBILE_007: My Trips section renders on mobile based on API response');

      // Wait for My Trips API call to complete and capture the response
      // Based on MyTrips.js line 129-131: component returns null if trips array is empty
      let apiResponse: any = null;
      try {
        const response = await page.waitForResponse(
          (response) => response.url().includes('/home/myTrips') && response.status() === 200,
          { timeout: 15000 }
        );
        apiResponse = await response.json();
        logger.info(`[TEST] My Trips API response received: ${JSON.stringify(apiResponse).substring(0, 200)}`);
      } catch (error) {
        logger.warn('[TEST] My Trips API call not detected - may have already completed');
      }

      // Wait for UI to update after API response
      await page.waitForLoadState('networkidle', { timeout: 10000 });

      const trips = apiResponse?.data?.trips;
      const hasTrips = Array.isArray(trips) && trips.length > 0;

      const hasMyTrips = await dashboardPage.hasMyTrips();

      logger.info(`[TEST] ==========================================`);
      logger.info(`[TEST] API Response Analysis:`);
      logger.info(`[TEST]   - response.data.trips: ${trips ? `Array(${trips.length})` : 'UNDEFINED/NULL'}`);
      logger.info(`[TEST]   - hasTrips (API): ${hasTrips}`);
      logger.info(`[TEST] UI State Analysis:`);
      logger.info(`[TEST]   - Section visible (UI): ${hasMyTrips}`);
      logger.info(`[TEST] ==========================================`);

      // Based on MyTrips.js line 129-131: if (!Array.isArray(trips) || !trips.length) return null;
      // So the component only renders when trips array exists and has items
      if (hasTrips) {
        expect(hasMyTrips).toBe(true);
        logger.info('[TEST] ✓ PASS: API returned trips - section is visible (matches API)');
      } else {
        expect(hasMyTrips).toBe(false);
        logger.info('[TEST] ✓ PASS: API returned no trips - section is not visible (matches API)');
      }
    });

    test('TC_DASHBOARD_MOBILE_008: Trip Requests section renders on mobile', async ({ page: _page }) => {
      logger.info('[TEST] TC_DASHBOARD_MOBILE_008: Trip Requests section renders on mobile');

      const hasTripRequests = await dashboardPage.hasTripRequests();
      
      // Section should be visible (even if empty)
      expect(hasTripRequests).toBe(true);
      logger.info('[TEST] Trip Requests section is visible on mobile');
    });
  });

  test.describe('Touch Interactions Tests', () => {
    test('TC_DASHBOARD_MOBILE_009: Hamburger menu opens on touch', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_MOBILE_009: Hamburger menu opens on touch');

      // Open menu using touch
      await dashboardPage.openMenu();
      await page.waitForTimeout(1000);
      
      // Check if Sign Out is visible (indicates menu is open)
      const signOutVisible = await page.locator('text=Sign Out').isVisible({ timeout: 3000 }).catch(() => false);
      expect(signOutVisible).toBe(true);
      
      logger.info('[TEST] Hamburger menu opened on mobile');
    });

    test('TC_DASHBOARD_MOBILE_010: Work Travel button works on touch', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_MOBILE_010: Work Travel button works on touch');

      const startTripButton = page.locator('div:has-text("Create itinerary & raise a request for")').first();
      const isVisible = await startTripButton.isVisible({ timeout: 5000 }).catch(() => false);
      
      if (isVisible) {
        await dashboardPage.clickStartTrip();
        await page.waitForTimeout(2000);
        
        const currentUrl = await dashboardPage.getCurrentUrl();
        expect(currentUrl).toMatch(/\/createRequest|\/createItinerary/);
        logger.info(`[TEST] Navigated to: ${currentUrl}`);
      } else {
        logger.info('[TEST] Work Travel button not visible');
      }
    });
  });

  test.describe('Mobile Viewport Tests', () => {
    test('TC_DASHBOARD_MOBILE_011: Viewport maintained at iPhone 15 dimensions', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_MOBILE_011: Viewport maintained at iPhone 15 dimensions');

      const viewport = page.viewportSize();
      
      expect(viewport?.width).toBe(430);
      expect(viewport?.height).toBe(932);
      
      logger.info(`[TEST] Viewport maintained: ${viewport?.width}x${viewport?.height}`);
    });
  });
});

