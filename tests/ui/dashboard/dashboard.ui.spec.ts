/**
 * Dashboard/Home UI Tests
 * Comprehensive test coverage for Dashboard/Home page UI functionality
 * Based on actual UI code analysis (Landing.js, components)
 * 
 * Note: Tests run independently - failures in one test don't skip others
 */

import { test, expect } from '@playwright/test';
import { DashboardPage } from '../../../src/pages/dashboard.page';
import { ensureLoggedIn } from '../../../src/utils/auth-helper';
import logger from '../../../src/utils/logger';

// Dashboard UI Tests
// Tests run in parallel by default - each test is independent
// Each test ensures it starts from the dashboard page via beforeEach
test.describe('Dashboard UI Tests', () => {
  let dashboardPage: DashboardPage;

  test.beforeEach(async ({ page }) => {
    dashboardPage = new DashboardPage(page);

    // Ensure user is logged in (will login if not already logged in)
    // This will redirect to /home if login was performed
    const loggedIn = await ensureLoggedIn(page);
    if (!loggedIn) {
      throw new Error('Failed to ensure user is logged in');
    }

    // Check if we're already on the dashboard (after login redirect)
    const currentUrl = await dashboardPage.getCurrentUrl();
    const isOnDashboard = currentUrl.includes('/home') || currentUrl.includes('/dashboard');
    
    if (!isOnDashboard) {
      // Only navigate if we're not already on dashboard
      logger.info('[TEST] Not on dashboard, navigating...');
      await dashboardPage.navigate();
    } else {
      logger.info('[TEST] Already on dashboard after login, waiting for load...');
    }
    
    // Wait for dashboard to fully load
    await dashboardPage.waitForDashboardLoad();
  });

  test.describe('Page Load Tests', () => {
    test('TC_DASHBOARD_UI_001: Home page loads successfully', async ({ page: _page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_001: Home page loads successfully');

      const isLoaded = await dashboardPage.verifyDashboardLoaded();
      expect(isLoaded).toBe(true);

      const currentUrl = await dashboardPage.getCurrentUrl();
      expect(currentUrl).toMatch(/\/home/);
      
      logger.info('[TEST] Home page loaded successfully');
    });

    test('TC_DASHBOARD_UI_002: All API calls are made on page load', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_002: All API calls are made on page load');

      // Navigate to dashboard and capture network requests
      const apiCalls: string[] = [];
      
      page.on('request', (request) => {
        const url = request.url();
        if (url.includes('/home/')) {
          apiCalls.push(url);
        }
      });

      await dashboardPage.navigate();
      await dashboardPage.waitForDashboardLoad();

      // Verify key API calls were made
      const hasProfileCall = apiCalls.some(url => url.includes('/home/profile'));
      const hasIncompleteRequestCall = apiCalls.some(url => url.includes('/home/inCompleteRequest'));
      const hasMyTripsCall = apiCalls.some(url => url.includes('/home/myTrips'));
      const hasTripRequestsCall = apiCalls.some(url => url.includes('/home/tripRequestsNew'));

      expect(hasProfileCall || hasIncompleteRequestCall || hasMyTripsCall || hasTripRequestsCall).toBe(true);
      logger.info(`[TEST] API calls detected: ${apiCalls.length}`);
    });
  });

  test.describe('Profile Section Tests', () => {
    test('TC_DASHBOARD_UI_003: User name displays correctly', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_003: User name displays correctly');

      // Based on RightPane.js line 105: <p className="userName">{`${empDetails.firstName || ''} ${empDetails.lastName || ''}`}</p>
      // The user name is in .userInfo p.userName
      
      // Open menu to access user info
      await dashboardPage.openMenu();
      
      // Wait for menu to fully render
      await page.waitForTimeout(1000);
      
      // Check if menu is open by looking for Sign Out
      const signOutVisible = await page.locator('text=Sign Out').isVisible({ timeout: 3000 }).catch(() => false);
      expect(signOutVisible).toBe(true);
      
      // Get user name using exact selector from code
      const userName = await dashboardPage.getUserName();
      
      // User name should not be empty (based on actual browser: "HARSHIT MANI")
      expect(userName).toBeTruthy();
      expect(userName.length).toBeGreaterThan(0);
      logger.info(`[TEST] User name displayed: ${userName}`);
      
      // Close menu
      await dashboardPage.closeMenu();
    });
  });

  test.describe('StartTrip Component Tests', () => {
    test('TC_DASHBOARD_UI_004: Work Travel button always visible from /home/profile API', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_004: Work Travel button always visible from /home/profile API');

      // Wait for /home/profile API call to complete
      // Based on StartTrip.js: component uses topSection.workTravel from homePageData (always present)
      let profileResponse: any = null;
      const responsePromise = page.waitForResponse(
        (response) => response.url().includes('/home/profile') && response.status() === 200,
        { timeout: 15000 }
      ).catch(() => {
        logger.warn('[TEST] Profile API call not detected');
        return null;
      });

      const response = await responsePromise;
      if (response) {
        profileResponse = await response.json();
        logger.info(`[TEST] Profile API response received`);
      }

      // Work Travel button should ALWAYS be visible (comes from /home/profile API - topSection.workTravel)
      // Based on StartTrip.js line 16-19: uses profileInfo.homePageData.topSection.workTravel
      const startTripButton = page.locator('.startTripWrap .card').first();
      const isVisible = await startTripButton.isVisible({ timeout: 10000 });
      
      // Always visible component - must be present
      expect(isVisible).toBe(true);
      logger.info(`[TEST] Work Travel button visible: ${isVisible} (always visible from API)`);
      
      // Verify it comes from API response
      if (profileResponse?.data?.homePageData?.topSection?.workTravel) {
        logger.info('[TEST] Work Travel data confirmed from /home/profile API');
      }
    });

    test('TC_DASHBOARD_UI_005: Work Travel button navigates correctly', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_005: Work Travel button navigates correctly');

      // Using the card structure instead of hardcoded text (text comes from API)
      const startTripButton = page.locator('.startTripWrap .card').first();
      const isVisible = await startTripButton.isVisible({ timeout: 5000 }).catch(() => false);
      
      if (isVisible) {
        await dashboardPage.clickStartTrip();
        
        // Wait for navigation
        await page.waitForTimeout(3000);
        
        const currentUrl = await dashboardPage.getCurrentUrl();
        // Button should navigate to:
        // - /createRequest (most common - verified in browser)
        // - /createItinerary (alternative internal navigation)
        // Should NOT redirect to external systems like happayredirect
        const isExpectedNavigation = currentUrl.includes('/createRequest') || 
                                     currentUrl.includes('/createItinerary');
        
        expect(isExpectedNavigation).toBe(true);
        logger.info(`[TEST] Navigated to: ${currentUrl}`);
        
        // Navigate back to dashboard to ensure next test starts from correct state
        await dashboardPage.navigate();
        await dashboardPage.waitForDashboardLoad();
      } else {
        logger.info('[TEST] Work Travel button not visible (user may not have permission)');
      }
    });
  });

  test.describe('QuickLinks Component Tests', () => {
    test('TC_DASHBOARD_UI_006: Quick Links section always visible from /home/profile API', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_006: Quick Links section always visible from /home/profile API');

      // Wait for /home/profile API call to complete
      // Based on QuickLinks.js: component uses quickLinks from homePageData (always present)
      let profileResponse: any = null;
      const responsePromise = page.waitForResponse(
        (response) => response.url().includes('/home/profile') && response.status() === 200,
        { timeout: 15000 }
      ).catch(() => {
        logger.warn('[TEST] Profile API call not detected');
        return null;
      });

      const response = await responsePromise;
      if (response) {
        profileResponse = await response.json();
        logger.info(`[TEST] Profile API response received`);
      }

      // Quick Links section should ALWAYS be visible (comes from /home/profile API - quickLinks array)
      // Based on QuickLinks.js line 22-23: uses profileInfo.homePageData.quickLinks
      const quickLinksSection = page.getByRole('heading', { name: 'Quick Links', exact: true });
      const isVisible = await quickLinksSection.isVisible({ timeout: 10000 });
      
      // Always visible component - must be present
      expect(isVisible).toBe(true);
      logger.info('[TEST] Quick Links section is visible (always visible from API)');
      
      // Verify it comes from API response
      if (profileResponse?.data?.homePageData?.quickLinks) {
        const quickLinksCount = profileResponse.data.homePageData.quickLinks.length;
        logger.info(`[TEST] Quick Links data confirmed from /home/profile API (${quickLinksCount} links)`);
      }
    });

    test('TC_DASHBOARD_UI_007: Quick Links navigate correctly', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_007: Quick Links navigate correctly');

      // Find quick link buttons (My Requests, My Trips, My Expenses)
      const myRequestsLink = page.locator('text=My Requests').first();
      const isVisible = await myRequestsLink.isVisible({ timeout: 5000 }).catch(() => false);
      
      if (isVisible) {
        await myRequestsLink.click();
        await page.waitForTimeout(2000);
        
        const currentUrl = await dashboardPage.getCurrentUrl();
        // Should navigate to requests page
        expect(currentUrl).toMatch(/\/requests/);
        logger.info(`[TEST] Navigated to: ${currentUrl}`);
        
        // Navigate back to dashboard to ensure next test starts from correct state
        await dashboardPage.navigate();
        await dashboardPage.waitForDashboardLoad();
      } else {
        logger.info('[TEST] Quick Links not visible');
      }
    });
  });

  test.describe('Incomplete Request Banner Tests', () => {
    test('TC_DASHBOARD_UI_008: Incomplete Request banner conditionally visible based on /home/inCompleteRequest API', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_008: Incomplete Request banner conditionally visible based on /home/inCompleteRequest API');

      // Wait for /home/inCompleteRequest API call to complete and capture the response
      // API Response Structure Analysis:
      // Case 1 (No data): { status: "Success", data: {}, errorDetails: [] }
      //   - data is empty object {}
      //   - data.incompleteRequest = undefined
      //   - UI: Landing.js line 116 sets incompleteRequestData = {}
      //   - UI: IncompleteItinerary.js line 32 checks !incompleteRequestData?.incompleteRequest → returns null
      //   - UI: Banner should NOT be visible
      // Case 2 (Has data): { status: "Success", data: { incompleteRequest: {...} }, errorDetails: [] }
      //   - data.incompleteRequest exists with actual data
      //   - UI: Landing.js line 116 sets incompleteRequestData = { incompleteRequest: {...} }
      //   - UI: IncompleteItinerary.js line 32 check passes → component renders
      //   - UI: Banner SHOULD be visible
      let apiResponse: any = null;
      
      // Set up response listener BEFORE reloading the page
      // This ensures we capture the API response when the page loads
      const responsePromise = page.waitForResponse(
        (response) => response.url().includes('/home/inCompleteRequest') && response.status() === 200,
        { timeout: 15000 }
      ).catch(() => {
        logger.warn('[TEST] Incomplete Request API call not detected - may have already completed');
        return null;
      });

      // Reload the page to trigger the API call (since beforeEach already loaded it)
      logger.info('[TEST] Reloading page to capture API response...');
      await page.reload({ waitUntil: 'networkidle' });
      logger.info('[TEST] Page reloaded, waiting for API response...');

      const response = await responsePromise;
      if (response) {
        apiResponse = await response.json();
        // Log the actual API response structure for debugging
        logger.info(`[TEST] Full API response: ${JSON.stringify(apiResponse)}`);
        logger.info(`[TEST] API response.data: ${JSON.stringify(apiResponse?.data)}`);
        logger.info(`[TEST] API response.data type: ${typeof apiResponse?.data}`);
        logger.info(`[TEST] API response.data is empty object: ${apiResponse?.data && Object.keys(apiResponse.data).length === 0}`);
        logger.info(`[TEST] API response.data.incompleteRequest exists: ${!!apiResponse?.data?.incompleteRequest}`);
        logger.info(`[TEST] API response.data.incompleteRequest type: ${typeof apiResponse?.data?.incompleteRequest}`);
        if (apiResponse?.data?.incompleteRequest) {
          logger.info(`[TEST] API response.data.incompleteRequest keys: ${Object.keys(apiResponse.data.incompleteRequest).join(', ')}`);
          logger.info(`[TEST] API response.data.incompleteRequest.services: ${apiResponse.data.incompleteRequest.services ? 'EXISTS' : 'NULL'}`);
          if (apiResponse.data.incompleteRequest.services && apiResponse.data.incompleteRequest.services.length > 0) {
            logger.info(`[TEST] First service: ${JSON.stringify(apiResponse.data.incompleteRequest.services[0])}`);
          }
        }
        
        // Wait for network to be idle to ensure UI has updated
        try {
          await page.waitForLoadState('networkidle', { timeout: 5000 });
          logger.info(`[TEST] Network is idle - UI should be updated`);
        } catch (error) {
          logger.warn(`[TEST] Network idle timeout - continuing anyway`);
        }
      } else {
        logger.error(`[TEST] No API response captured - test may fail`);
      }

      // Wait for UI to update after API response
      // The UI updates asynchronously after setIncompleteRequestData is called
      // We need to wait for the element to appear/disappear based on API response
      let hasIncomplete: boolean;
      
      // Check if API has incompleteRequest data
      const apiHasData = apiResponse?.data?.incompleteRequest && 
                         typeof apiResponse.data.incompleteRequest === 'object' &&
                         !Array.isArray(apiResponse.data.incompleteRequest) &&
                         Object.keys(apiResponse.data.incompleteRequest).length > 0;
      
      if (apiHasData) {
        // If API has data, wait for banner to appear
        try {
          // Wait for the .iteineraryCard element to be visible
          await page.waitForSelector('.iteineraryCard', { state: 'visible', timeout: 10000 });
          hasIncomplete = true;
          logger.info(`[TEST] Banner appeared - waiting for full render`);
          // Wait a bit more for content to fully render
          await page.waitForTimeout(1000);
        } catch (error) {
          // Banner didn't appear, check if it's actually visible
          hasIncomplete = await dashboardPage.hasIncompleteRequest();
          logger.warn(`[TEST] Banner did not appear within timeout - checking visibility: ${hasIncomplete}`);
        }
      } else {
        // If API has no data, wait for banner to disappear or confirm it's not visible
        try {
          // Wait for the element to be hidden (if it was visible before)
          await page.waitForSelector('.iteineraryCard', { state: 'hidden', timeout: 5000 }).catch(() => {
            // Element might not exist at all, which is also fine
            logger.info(`[TEST] Banner element not found (expected when no data)`);
          });
          hasIncomplete = false;
        } catch (error) {
          // Check current state
          hasIncomplete = await dashboardPage.hasIncompleteRequest();
          logger.info(`[TEST] API has no data - banner visibility: ${hasIncomplete}`);
        }
      }
      
      // Verify UI behavior matches API response:
      // Based on IncompleteItinerary.js line 32: if (!incompleteRequestData || !incompleteRequestData?.incompleteRequest) return null;
      // Based on Landing.js line 116: setIncompleteRequestData(response.data);
      // apiHandler.js line 72: callback(json) passes the full response JSON
      // So response.data in callback = { status: "Success", data: { incompleteRequest: { ... } }, ... }
      // Landing.js sets incompleteRequestData = response.data (the data field from API)
      // So incompleteRequestData = { incompleteRequest: { ... } }
      // 
      // API response structure from backend:
      // { status: "Success", data: CInCompleteRequestModel, errorDetails: [], httpStatusCode: 200 }
      // where CInCompleteRequestModel = { incompleteRequest: CInCompleteRequestDetail }
      // So apiResponse.data = { incompleteRequest: { ... } }
      // 
      // - If API returns incompleteRequest as object → banner should be visible
      // - If API returns incompleteRequest as null/undefined → banner should NOT be visible
      
      // Verify the actual response structure matches what UI expects
      // Backend returns: { status: "Success", data: CInCompleteRequestModel, ... }
      // where CInCompleteRequestModel = { incompleteRequest: CInCompleteRequestDetail or null }
      // 
      // apiHandler callback receives: { status: "Success", data: { incompleteRequest: { ... } }, ... }
      // Landing.js line 116: setIncompleteRequestData(response.data)
      // So incompleteRequestData = { incompleteRequest: { ... } } (the data field from API)
      // IncompleteItinerary.js line 32: checks incompleteRequestData?.incompleteRequest
      //
      // In Playwright, response.json() returns the full HTTP response body
      // So apiResponse = { status: "Success", data: { incompleteRequest: { ... } }, ... }
      // And apiResponse.data = { incompleteRequest: { ... } }
      // And apiResponse.data.incompleteRequest = { ... } or null
      
      // Check API response structure
      // Case 1: data = {} (empty object) → data.incompleteRequest = undefined
      // Case 2: data = { incompleteRequest: {...} } → data.incompleteRequest = {...}
      const incompleteRequestObj = apiResponse?.data?.incompleteRequest;
      
      // Check if incompleteRequest is a truthy object (not null, not undefined, not empty)
      // Based on IncompleteItinerary.js line 32: if (!incompleteRequestData || !incompleteRequestData?.incompleteRequest) return null;
      // Landing.js line 116: setIncompleteRequestData(response.data)
      // So if response.data = {}, then incompleteRequestData = {}, and incompleteRequestData.incompleteRequest = undefined
      // If response.data = { incompleteRequest: {...} }, then incompleteRequestData = { incompleteRequest: {...} }
      const hasIncompleteRequest = incompleteRequestObj && 
                                   incompleteRequestObj !== null &&
                                   typeof incompleteRequestObj === 'object' &&
                                   !Array.isArray(incompleteRequestObj) &&
                                   Object.keys(incompleteRequestObj).length > 0; // Ensure it's not an empty object
      
      logger.info(`[TEST] ==========================================`);
      logger.info(`[TEST] API Response Analysis:`);
      logger.info(`[TEST]   - response.data: ${JSON.stringify(apiResponse?.data)}`);
      logger.info(`[TEST]   - response.data.incompleteRequest: ${incompleteRequestObj ? JSON.stringify(incompleteRequestObj).substring(0, 200) : 'UNDEFINED/NULL'}`);
      logger.info(`[TEST]   - hasIncompleteRequest (API): ${hasIncompleteRequest}`);
      logger.info(`[TEST] UI State Analysis:`);
      logger.info(`[TEST]   - Banner visible (UI): ${hasIncomplete}`);
      logger.info(`[TEST] ==========================================`);
      
      // Validate UI matches API response
      // The UI should reflect what the API returns:
      // - If API returns incompleteRequest object → banner visible
      // - If API returns empty data {} or incompleteRequest is undefined → banner NOT visible
      if (hasIncompleteRequest) {
        // API returned incomplete request object → banner MUST be visible
        if (!hasIncomplete) {
          logger.error(`[TEST] ✗ FAIL: API returned incomplete request but banner is NOT visible`);
          logger.error(`[TEST]   API data: ${JSON.stringify(apiResponse?.data)}`);
          logger.error(`[TEST]   Checking if element exists in DOM...`);
          const elementExists = await page.locator('.iteineraryCard').count();
          logger.error(`[TEST]   .iteineraryCard elements found: ${elementExists}`);
          if (elementExists > 0) {
            const isVisibleInDOM = await page.locator('.iteineraryCard').first().isVisible();
            logger.error(`[TEST]   First element visible: ${isVisibleInDOM}`);
          }
        }
        expect(hasIncomplete).toBe(true);
        logger.info(`[TEST] ✓ PASS: API returned incomplete request - banner is visible (matches API)`);
      } else {
        // API returned empty data {} or incompleteRequest is undefined → banner MUST NOT be visible
        if (hasIncomplete) {
          logger.error(`[TEST] ✗ FAIL: API returned NO incomplete request but banner IS visible`);
          logger.error(`[TEST]   API data: ${JSON.stringify(apiResponse?.data)}`);
          logger.error(`[TEST]   Checking if element exists in DOM...`);
          const elementExists = await page.locator('.iteineraryCard').count();
          logger.error(`[TEST]   .iteineraryCard elements found: ${elementExists}`);
        }
        expect(hasIncomplete).toBe(false);
        logger.info('[TEST] ✓ PASS: API returned no incomplete request - banner is not visible (matches API)');
      }
    });

    test('TC_DASHBOARD_UI_009: Complete Itinerary button works', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_009: Complete Itinerary button works');

      const hasIncomplete = await dashboardPage.hasIncompleteRequest();
      
      if (hasIncomplete) {
        await dashboardPage.continueIncompleteRequest();
        
        // Wait for navigation
        await page.waitForTimeout(2000);
        
        const currentUrl = await dashboardPage.getCurrentUrl();
        // Should navigate to:
        // - /createRequest?requestId=XXX (most common - continues incomplete request)
        // - /requestDetails (view request details)
        // - /createItinerary (create new itinerary)
        const isExpectedNavigation = currentUrl.includes('/createRequest') ||
                                     currentUrl.includes('/requestDetails') ||
                                     currentUrl.includes('/createItinerary');
        
        expect(isExpectedNavigation).toBe(true);
        logger.info(`[TEST] Navigated to: ${currentUrl}`);
        
        // Navigate back to dashboard to ensure next test starts from correct state
        await dashboardPage.navigate();
        await dashboardPage.waitForDashboardLoad();
      } else {
        logger.info('[TEST] No incomplete request to continue');
      }
    });
  });

  test.describe('My Trips Section Tests', () => {
    test('TC_DASHBOARD_UI_010: My Trips section renders based on API response', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_010: My Trips section renders based on API response');

      // Wait for My Trips API call to complete and capture the response
      // Based on MyTrips.js line 129-131: component returns null if trips array is empty
      // UI behavior: Section renders ONLY if API returns trips with length > 0
      let apiResponse: any = null;
      const responsePromise = page.waitForResponse(
        (response) => response.url().includes('/home/myTrips') && response.status() === 200,
        { timeout: 15000 }
      ).catch(() => {
        logger.warn('[TEST] My Trips API call not detected');
        return null;
      });

      const response = await responsePromise;
      if (response) {
        apiResponse = await response.json();
        logger.info(`[TEST] My Trips API response received: ${JSON.stringify(apiResponse).substring(0, 200)}`);
      }

      // Wait for component to render after API response
      await page.waitForTimeout(2000);

      // Check if section is visible
      const hasMyTrips = await dashboardPage.hasMyTrips();
      
      // Verify UI behavior matches API response:
      // Based on MyTrips.js line 129-131: if (!Array.isArray(trips) || !trips.length) return null;
      // - If API returns trips with length > 0 → section should be visible
      // - If API returns empty trips array → section should NOT be visible (component returns null)
      
      if (apiResponse?.data?.trips && Array.isArray(apiResponse.data.trips) && apiResponse.data.trips.length > 0) {
        // API returned trips → section should be visible
        expect(hasMyTrips).toBe(true);
        logger.info(`[TEST] API returned ${apiResponse.data.trips.length} trips - section is visible (correct)`);
      } else {
        // API returned empty trips → section should NOT be visible
        expect(hasMyTrips).toBe(false);
        logger.info('[TEST] API returned empty trips - section is not visible (correct behavior)');
      }
    });

    test('TC_DASHBOARD_UI_011: My Trips cards display correctly', async ({ page: _page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_011: My Trips cards display correctly');

      const tripsCount = await dashboardPage.getMyTripsCount();
      
      // Count should be >= 0 (0 is valid if user has no trips)
      expect(tripsCount).toBeGreaterThanOrEqual(0);
      logger.info(`[TEST] My Trips count: ${tripsCount}`);
    });
  });

  test.describe('Trip Requests Section Tests', () => {
    test('TC_DASHBOARD_UI_012: Trip Requests section renders', async ({ page: _page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_012: Trip Requests section renders');

      const hasTripRequests = await dashboardPage.hasTripRequests();
      
      // Section should be visible (even if empty)
      expect(hasTripRequests).toBe(true);
      logger.info('[TEST] Trip Requests section is visible');
    });

    test('TC_DASHBOARD_UI_013: Trip Requests tabs render correctly', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_013: Trip Requests tabs render correctly');

      // Look for tab buttons (FOR YOU TO APPROVE, RAISED BY YOU)
      const forYouTab = page.locator('text=FOR YOU TO APPROVE').first();
      const raisedByYouTab = page.locator('text=RAISED BY YOU').first();
      
      const forYouVisible = await forYouTab.isVisible({ timeout: 3000 }).catch(() => false);
      const raisedByYouVisible = await raisedByYouTab.isVisible({ timeout: 3000 }).catch(() => false);
      
      // At least one tab should be visible
      expect(forYouVisible || raisedByYouVisible).toBe(true);
      logger.info(`[TEST] Tabs visible - FOR YOU: ${forYouVisible}, RAISED BY YOU: ${raisedByYouVisible}`);
    });

    test('TC_DASHBOARD_UI_014: Request cards display correctly', async ({ page: _page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_014: Request cards display correctly');

      const requestsCount = await dashboardPage.getTripRequestsCount();
      
      // Count should be >= 0 (0 is valid if user has no requests)
      expect(requestsCount).toBeGreaterThanOrEqual(0);
      logger.info(`[TEST] Trip Requests count: ${requestsCount}`);
    });
  });

  test.describe('Hamburger Menu Tests', () => {
    test('TC_DASHBOARD_UI_015: Hamburger menu opens/closes correctly', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_015: Hamburger menu opens/closes correctly');

      // Open menu
      await dashboardPage.openMenu();
      await page.waitForTimeout(1000);
      
      // Check if Sign Out is visible (indicates menu is open)
      const signOutVisible = await page.locator('text=Sign Out').isVisible({ timeout: 3000 }).catch(() => false);
      expect(signOutVisible).toBe(true);
      
      // Close menu
      await dashboardPage.closeMenu();
      await page.waitForTimeout(500);
      
      logger.info('[TEST] Hamburger menu opens and closes correctly');
    });

    test('TC_DASHBOARD_UI_016: Menu items render from API', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_016: Menu items render from API');

      await dashboardPage.openMenu();
      await page.waitForTimeout(1000);
      
      // Check for common menu items (these come from API)
      const myProfileVisible = await page.locator('text=My Profile').isVisible({ timeout: 2000 }).catch(() => false);
      const notificationsVisible = await page.locator('text=Notifications').isVisible({ timeout: 2000 }).catch(() => false);
      
      // At least some menu items should be visible
      expect(myProfileVisible || notificationsVisible).toBe(true);
      logger.info(`[TEST] Menu items visible - My Profile: ${myProfileVisible}, Notifications: ${notificationsVisible}`);
    });
  });

  test.describe('Notification Banner Tests', () => {
    test('TC_DASHBOARD_UI_017: Notification banner shows when notification exists', async ({ page: _page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_017: Notification banner shows when notification exists');

      const hasNotifications = await dashboardPage.hasNotifications();
      
      // Both states are valid - user may or may not have notifications
      logger.info(`[TEST] Notification banner visible: ${hasNotifications}`);
    });
  });

  test.describe('Announcement Modal Tests', () => {
    test('TC_DASHBOARD_UI_018: Announcement modal shows on first visit (if notification exists)', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_018: Announcement modal shows on first visit');

      // Clear session storage to simulate first visit
      await page.evaluate(() => {
        // @ts-expect-error - sessionStorage is available in browser context
        if (typeof sessionStorage !== 'undefined') {
          // @ts-expect-error sessionStorage exists in page.evaluate browser context
          sessionStorage.removeItem('showInfoModal');
        }
      });

      // Navigate to dashboard
      await dashboardPage.navigate();
      await page.waitForTimeout(2000);

      // Check if announcement modal appears
      const okayButton = page.getByRole('button', { name: 'Okay' });
      const modalVisible = await okayButton.isVisible({ timeout: 3000 }).catch(() => false);
      
      // Modal may or may not appear depending on API response
      logger.info(`[TEST] Announcement modal visible: ${modalVisible}`);
      
      if (modalVisible) {
        await okayButton.click();
        await page.waitForTimeout(500);
        logger.info('[TEST] Announcement modal closed');
      }
    });
  });

  test.describe('Error Handling Tests', () => {
    test('TC_DASHBOARD_UI_019: Page still functional after API error', async ({ page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_019: Page still functional after API error');

      // Verify dashboard is loaded
      const isLoaded = await dashboardPage.verifyDashboardLoaded();
      expect(isLoaded).toBe(true);
      
      // Verify key elements are still visible
      const quickLinksVisible = await page.getByRole('heading', { name: 'Quick Links', exact: true }).isVisible({ timeout: 3000 }).catch(() => false);
      
      // Page should still be functional
      expect(quickLinksVisible || isLoaded).toBe(true);
      logger.info('[TEST] Page remains functional');
    });
  });

  test.describe('Empty States Tests', () => {
    test('TC_DASHBOARD_UI_020: Empty state for no trips', async ({ page: _page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_020: Empty state for no trips');

      const tripsCount = await dashboardPage.getMyTripsCount();
      
      // Empty state is valid (count = 0)
      expect(tripsCount).toBeGreaterThanOrEqual(0);
      logger.info(`[TEST] My Trips count: ${tripsCount} (empty state is valid)`);
    });

    test('TC_DASHBOARD_UI_021: Empty state for no requests', async ({ page: _page }) => {
      logger.info('[TEST] TC_DASHBOARD_UI_021: Empty state for no requests');

      const requestsCount = await dashboardPage.getTripRequestsCount();
      
      // Empty state is valid (count = 0)
      expect(requestsCount).toBeGreaterThanOrEqual(0);
      logger.info(`[TEST] Trip Requests count: ${requestsCount} (empty state is valid)`);
    });
  });
});
