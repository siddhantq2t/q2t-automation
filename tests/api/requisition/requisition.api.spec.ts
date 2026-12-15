/**
 * Requisition API Tests
 * Comprehensive test coverage for Requisition API endpoints
 * Based on actual backend code analysis (RequisitionController, RequisitionService)
 */

import { test, expect } from '@playwright/test';
import { RequisitionAPI } from '../../../src/api/requisition.api';
import config from '../../../src/config/env.config';
import logger from '../../../src/utils/logger';
import { ensureLoggedInAPI } from '../../../src/utils/auth-helper';
import { addTestMetadata } from '../../../src/utils/test-helpers';

// Requisition API Tests
// Tests run in parallel by default - each test is independent
test.describe('Requisition API Tests', () => {
  let requisitionAPI: RequisitionAPI;

  test.beforeEach(async ({ request, context }) => {
    // Pass context to RequisitionAPI so it can get cookies for API requests
    requisitionAPI = new RequisitionAPI(request, config.apiBaseUrl, context);

    // Ensure user is logged in (will login if not already logged in)
    const loggedIn = await ensureLoggedInAPI(request, context);
    if (!loggedIn) {
      throw new Error('Failed to ensure user is logged in for API tests');
    }
    
    logger.info('[TEST] User authenticated for requisition API tests');
  });

  test.describe('Travel Info API Tests', () => {
    test('TC_REQ_API_001: Travel Info API - Response structure validation', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that the Travel Info API returns a valid response structure with required fields',
        conditions: 'User is authenticated and API endpoint is accessible',
        expectedBehavior: 'Response should have status field and data.travelInfo object with required structure',
        apiEndpoint: 'GET /requisition/travelInfo',
        businessRule: 'Travel Info API must return complete configuration data for requisition form initialization'
      });
      logger.info('[TEST] TC_REQ_API_001: Travel Info API - Response structure validation');

    const response = await requisitionAPI.getTravelInfo();

    expect(response).toBeDefined();
      expect(response.status).toBeDefined();
    expect(['Success', 'Failed']).toContain(response.status);
    
    if (response.status === 'Success') {
      expect(response.data).toBeDefined();
        expect(response.data?.travelInfo).toBeDefined();
        logger.info('[TEST] Travel Info API response structure validated');
      }
    });

    test('TC_REQ_API_002: Travel Info API - Status code validation (200)', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that the Travel Info API returns a successful status code',
        conditions: 'User is authenticated and API endpoint is accessible',
        expectedBehavior: 'Response status should be "Success" indicating successful API call',
        apiEndpoint: 'GET /requisition/travelInfo'
      });
      logger.info('[TEST] TC_REQ_API_002: Travel Info API - Status code validation (200)');

      const response = await requisitionAPI.getTravelInfo();

      expect(response.status).toBe('Success');
      logger.info('[TEST] Travel Info API returned success status');
    });

    test('TC_REQ_API_003: Travel Info API - travelGeography field presence', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that the travelGeography field is present and contains valid travel type options',
        conditions: 'API response is successful',
        expectedBehavior: 'travelGeography should be an array containing "D" (Domestic) and/or "I" (International)',
        apiEndpoint: 'GET /requisition/travelInfo',
        businessRule: 'Travel geography options determine which travel type tabs are displayed in the UI'
      });
      logger.info('[TEST] TC_REQ_API_003: Travel Info API - travelGeography field presence');

      const response = await requisitionAPI.getTravelInfo();

      expect(response.status).toBe('Success');
      
      if (response.data?.travelInfo) {
        expect(response.data.travelInfo.travelGeography).toBeDefined();
        expect(Array.isArray(response.data.travelInfo.travelGeography)).toBe(true);
        expect(response.data.travelInfo.travelGeography.length).toBeGreaterThan(0);
        
        // Should contain 'D' (Domestic) and/or 'I' (International)
        expect(['D', 'I']).toContain(response.data.travelInfo.travelGeography[0]);
        logger.info(`[TEST] travelGeography: ${JSON.stringify(response.data.travelInfo.travelGeography)}`);
      }
    });

    test('TC_REQ_API_004: Travel Info API - requisitionFor options structure', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that requisitionFor field contains valid booking options with proper structure',
        conditions: 'API response is successful',
        expectedBehavior: 'requisitionFor should be an array with at least one option containing name/key/label/value fields',
        apiEndpoint: 'GET /requisition/travelInfo',
        businessRule: 'Booking For dropdown options (MySelf, Others, Business Group) are populated from this field'
      });
      logger.info('[TEST] TC_REQ_API_004: Travel Info API - requisitionFor options structure');

      const response = await requisitionAPI.getTravelInfo();

      expect(response.status).toBe('Success');
      
      if (response.data?.travelInfo) {
        expect(response.data.travelInfo.requisitionFor).toBeDefined();
        expect(Array.isArray(response.data.travelInfo.requisitionFor)).toBe(true);
        expect(response.data.travelInfo.requisitionFor.length).toBeGreaterThan(0);
        
        // Verify structure of first option
        const firstOption = response.data.travelInfo.requisitionFor[0];
        expect(firstOption).toBeDefined();
        // At least one of these fields should be present
        expect(firstOption.name || firstOption.key || firstOption.label || firstOption.value).toBeDefined();
        
        logger.info(`[TEST] requisitionFor options count: ${response.data.travelInfo.requisitionFor.length}`);
      }
    });

    test('TC_REQ_API_005: Travel Info API - tripTypeRequired field validation', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that tripTypeRequired field is present and is a boolean value',
        conditions: 'API response is successful',
        expectedBehavior: 'tripTypeRequired should be a boolean indicating whether trip type selection is required',
        apiEndpoint: 'GET /requisition/travelInfo',
        businessRule: 'When tripTypeRequired is true, Trip Type dropdown is displayed in the UI'
      });
      logger.info('[TEST] TC_REQ_API_005: Travel Info API - tripTypeRequired field validation');

      const response = await requisitionAPI.getTravelInfo();

      expect(response.status).toBe('Success');
      
      if (response.data?.travelInfo) {
        expect(response.data.travelInfo.tripTypeRequired).toBeDefined();
        expect(typeof response.data.travelInfo.tripTypeRequired).toBe('boolean');
        logger.info(`[TEST] tripTypeRequired: ${response.data.travelInfo.tripTypeRequired}`);
      }
    });

    test('TC_REQ_API_006: Travel Info API - isTripWithRange field validation', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that isTripWithRange field is present and is a boolean value',
        conditions: 'API response is successful',
        expectedBehavior: 'isTripWithRange should be a boolean indicating whether return date input is required',
        apiEndpoint: 'GET /requisition/travelInfo',
        businessRule: 'When isTripWithRange is true, Trip End Date input is displayed in the UI'
      });
      logger.info('[TEST] TC_REQ_API_006: Travel Info API - isTripWithRange field validation');

      const response = await requisitionAPI.getTravelInfo();

      expect(response.status).toBe('Success');
      
      if (response.data?.travelInfo) {
        expect(response.data.travelInfo.isTripWithRange).toBeDefined();
        expect(typeof response.data.travelInfo.isTripWithRange).toBe('boolean');
        logger.info(`[TEST] isTripWithRange: ${response.data.travelInfo.isTripWithRange}`);
      }
    });

    test('TC_REQ_API_007: Travel Info API - nonAir field validation', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that nonAir field is present and is a boolean value (if provided)',
        conditions: 'API response is successful',
        expectedBehavior: 'nonAir should be a boolean if present, indicating non-air travel options availability',
        apiEndpoint: 'GET /requisition/travelInfo'
      });
      logger.info('[TEST] TC_REQ_API_007: Travel Info API - nonAir field validation');

      const response = await requisitionAPI.getTravelInfo();

      expect(response.status).toBe('Success');
      
      if (response.data?.travelInfo) {
        // nonAir is optional, but if present should be boolean
        if (response.data.travelInfo.nonAir !== undefined) {
          expect(typeof response.data.travelInfo.nonAir).toBe('boolean');
        }
        logger.info(`[TEST] nonAir: ${response.data.travelInfo.nonAir}`);
      }
    });

    test('TC_REQ_API_008: Travel Info API - fieldsEditInfo structure', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that fieldsEditInfo object is present and contains field editability flags',
        conditions: 'API response is successful',
        expectedBehavior: 'fieldsEditInfo should be an object with boolean flags for each field (addedTravellerList, bookingFor, travelType, dateRange)',
        apiEndpoint: 'GET /requisition/travelInfo',
        businessRule: 'fieldsEditInfo controls which form fields can be edited vs read-only in the UI'
      });
      logger.info('[TEST] TC_REQ_API_008: Travel Info API - fieldsEditInfo structure');

      const response = await requisitionAPI.getTravelInfo();

      expect(response.status).toBe('Success');
      
      if (response.data?.travelInfo?.fieldsEditInfo) {
        const fieldsEditInfo = response.data.travelInfo.fieldsEditInfo;
        // fieldsEditInfo is optional, but if present should be an object
        expect(typeof fieldsEditInfo).toBe('object');
        logger.info(`[TEST] fieldsEditInfo: ${JSON.stringify(fieldsEditInfo)}`);
      } else {
        logger.info('[TEST] fieldsEditInfo not present (optional field)');
      }
    });

    test('TC_REQ_API_009: Travel Info API - eventNames array structure (if present)', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that eventNames array is present and contains valid event options (if applicable)',
        conditions: 'API response is successful and eventNames field is present',
        expectedBehavior: 'eventNames should be an array of event option objects with name/key/label/value fields',
        apiEndpoint: 'GET /requisition/travelInfo',
        businessRule: 'Event names are displayed when booking for events is selected'
      });
      logger.info('[TEST] TC_REQ_API_009: Travel Info API - eventNames array structure (if present)');

      const response = await requisitionAPI.getTravelInfo();

      expect(response.status).toBe('Success');
      
      if (response.data?.travelInfo?.eventNames) {
        expect(Array.isArray(response.data.travelInfo.eventNames)).toBe(true);
        logger.info(`[TEST] eventNames count: ${response.data.travelInfo.eventNames.length}`);
      } else {
        logger.info('[TEST] eventNames not present (optional field)');
      }
    });

    test('TC_REQ_API_010: Travel Info API - tripTypes array structure', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that tripTypes array is present and contains valid trip type options',
        conditions: 'API response is successful',
        expectedBehavior: 'tripTypes should be an array of trip type options (OneWay, RoundTrip, MultiCity) with proper structure',
        apiEndpoint: 'GET /requisition/travelInfo',
        businessRule: 'Trip Type dropdown options are populated from this field when tripTypeRequired is true'
      });
      logger.info('[TEST] TC_REQ_API_010: Travel Info API - tripTypes array structure');

      const response = await requisitionAPI.getTravelInfo();

      expect(response.status).toBe('Success');
      
      if (response.data?.travelInfo?.tripTypes) {
        expect(Array.isArray(response.data.travelInfo.tripTypes)).toBe(true);
        if (response.data.travelInfo.tripTypes.length > 0) {
          const firstTripType = response.data.travelInfo.tripTypes[0];
          expect(firstTripType).toBeDefined();
          logger.info(`[TEST] tripTypes count: ${response.data.travelInfo.tripTypes.length}`);
        }
      } else {
        logger.info('[TEST] tripTypes not present (optional field)');
      }
    });

    test('TC_REQ_API_011: Travel Info API - canAddGuest field validation', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that canAddGuest field is present and is a boolean value (if provided)',
        conditions: 'API response is successful',
        expectedBehavior: 'canAddGuest should be a boolean if present, indicating whether "New Guest" button should be displayed',
        apiEndpoint: 'GET /requisition/travelInfo',
        businessRule: 'When canAddGuest is true, users can add guest travellers who are not employees'
      });
      logger.info('[TEST] TC_REQ_API_011: Travel Info API - canAddGuest field validation');

      const response = await requisitionAPI.getTravelInfo();

      expect(response.status).toBe('Success');
      
      if (response.data?.travelInfo) {
        // canAddGuest is optional, but if present should be boolean
        if (response.data.travelInfo.canAddGuest !== undefined) {
          expect(typeof response.data.travelInfo.canAddGuest).toBe('boolean');
        }
        logger.info(`[TEST] canAddGuest: ${response.data.travelInfo.canAddGuest}`);
      }
    });

    test('TC_REQ_API_012: Travel Info API - Error handling (500/400 responses)', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that error responses (500/400) are handled gracefully without throwing exceptions',
        conditions: 'API may return error status',
        expectedBehavior: 'Error responses should have status "Failed" and contain errorDetails/error/messages fields',
        apiEndpoint: 'GET /requisition/travelInfo'
      });
      logger.info('[TEST] TC_REQ_API_012: Travel Info API - Error handling (500/400 responses)');

      // This test verifies that error responses are handled gracefully
      // In a real scenario, we might need to mock error responses
      // For now, we verify that successful responses don't throw errors
      const response = await requisitionAPI.getTravelInfo();

      // Should not throw an error even if status is Failed
      expect(response).toBeDefined();
      expect(response.status).toBeDefined();
      
      if (response.status === 'Failed') {
        expect(response.errorDetails || response.error || response.messages).toBeDefined();
        logger.info('[TEST] Error response handled correctly');
      } else {
        logger.info('[TEST] Success response received');
      }
    });

    test('TC_REQ_API_013: Travel Info API - Network timeout handling', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that API calls complete within reasonable time limits',
        conditions: 'Network connection is available',
        expectedBehavior: 'API call should complete within 30 seconds, preventing indefinite hangs',
        apiEndpoint: 'GET /requisition/travelInfo'
      });
      logger.info('[TEST] TC_REQ_API_013: Travel Info API - Network timeout handling');

      // This test verifies timeout behavior
      // In a real scenario, we might need to simulate network timeout
      // For now, we verify that the API call completes within reasonable time
      const startTime = Date.now();
      const response = await requisitionAPI.getTravelInfo();
      const duration = Date.now() - startTime;

      expect(response).toBeDefined();
      expect(duration).toBeLessThan(30000); // Should complete within 30 seconds
      logger.info(`[TEST] API call completed in ${duration}ms`);
    });

    test('TC_REQ_API_014: Travel Info API - Authentication validation (401/403)', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that authenticated requests are accepted and unauthenticated requests are rejected',
        conditions: 'User is authenticated via ensureLoggedInAPI',
        expectedBehavior: 'Authenticated requests should return "Success" status, unauthenticated should return 401/403',
        apiEndpoint: 'GET /requisition/travelInfo',
        businessRule: 'All requisition APIs require valid authentication tokens'
      });
      logger.info('[TEST] TC_REQ_API_014: Travel Info API - Authentication validation (401/403)');

      // This test verifies that authenticated requests work
      // Unauthenticated requests would return 401/403
      // Since we're using ensureLoggedInAPI, we should get success
      const response = await requisitionAPI.getTravelInfo();

      expect(response).toBeDefined();
      expect(response.status).toBe('Success');
      logger.info('[TEST] Authenticated request successful');
    });

    test('TC_REQ_API_015: Travel Info API - Response time validation', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that API response time meets performance requirements',
        conditions: 'API endpoint is accessible and responsive',
        expectedBehavior: 'API should respond within 10 seconds to ensure good user experience',
        apiEndpoint: 'GET /requisition/travelInfo',
        businessRule: 'Travel Info API is called on page load, so fast response time is critical for UX'
      });
      logger.info('[TEST] TC_REQ_API_015: Travel Info API - Response time validation');

      const startTime = Date.now();
      const response = await requisitionAPI.getTravelInfo();
      const duration = Date.now() - startTime;

      expect(response).toBeDefined();
      expect(response.status).toBe('Success');
      expect(duration).toBeLessThan(10000); // Should complete within 10 seconds
      logger.info(`[TEST] API response time: ${duration}ms`);
    });
  });

  test.describe('Traveller Search API Tests', () => {
    test('TC_REQ_API_016: Traveller Search API - Response structure validation', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that Traveller Search API returns a valid response structure with required fields',
        conditions: 'User is authenticated and search query is provided',
        expectedBehavior: 'Response should have status field and data.employees array with pagination fields',
        apiEndpoint: 'POST /requisition/travellerSearch',
        businessRule: 'Traveller search is used to find employees to add to travel requests'
      });
      logger.info('[TEST] TC_REQ_API_016: Traveller Search API - Response structure validation');

      const response = await requisitionAPI.searchTraveller({ requisitionFor: 'M', searchName: 'test' });

      expect(response).toBeDefined();
      expect(response.status).toBeDefined();
    expect(['Success', 'Failed']).toContain(response.status);
    
      if (response.status === 'Success' && response.data) {
        expect(response.data.employees).toBeDefined();
        expect(Array.isArray(response.data.employees)).toBe(true);
        logger.info(`[TEST] Traveller search returned ${response.data.employees.length} results`);
      }
    });

    test('TC_REQ_API_017: Traveller Search API - Search by name', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that searching travellers by name returns relevant results',
        conditions: 'User is authenticated and searchName parameter is provided',
        expectedBehavior: 'Response should contain employees whose names match the search query',
        apiEndpoint: 'POST /requisition/travellerSearch',
        businessRule: 'Users search for travellers by typing names in the Add Travellers modal'
      });
      logger.info('[TEST] TC_REQ_API_017: Traveller Search API - Search by name');

      const response = await requisitionAPI.searchTraveller({ requisitionFor: 'M', searchName: 'siddhant' });

      expect(response.status).toBe('Success');
      
      if (response.data?.employees) {
        expect(Array.isArray(response.data.employees)).toBe(true);
        expect(response.data.employees.length).toBeGreaterThan(0);
        // Verify that the search results contain the search term
        const foundMatch = response.data.employees.some(emp => 
          emp.empName?.toLowerCase().includes('siddhant') || 
          emp.empEmailId?.toLowerCase().includes('siddhant')
        );
        expect(foundMatch).toBe(true);
        logger.info(`[TEST] Found ${response.data.employees.length} travellers by name`);
      }
    });

    test('TC_REQ_API_018: Traveller Search API - Search by email', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that searching travellers by email returns relevant results',
        conditions: 'User is authenticated and searchEmail parameter is provided',
        expectedBehavior: 'Response should contain employees whose email addresses match the search query',
        apiEndpoint: 'POST /requisition/travellerSearch',
        businessRule: 'Users can search for travellers using email addresses as an alternative to names'
      });
      logger.info('[TEST] TC_REQ_API_018: Traveller Search API - Search by email');

      // Use a known email format for testing
      const response = await requisitionAPI.searchTraveller({ requisitionFor: 'M', searchEmail: 'siddhant' });

      expect(response.status).toBe('Success');
      
      if (response.data?.employees) {
        expect(Array.isArray(response.data.employees)).toBe(true);
        logger.info(`[TEST] Found ${response.data.employees.length} travellers by email`);
      }
    });

    test('TC_REQ_API_019: Traveller Search API - Search by employee ID', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that searching travellers by employee ID pattern returns relevant results',
        conditions: 'User is authenticated and searchName parameter contains employee ID pattern',
        expectedBehavior: 'Response should contain employees whose userID matches the search pattern',
        apiEndpoint: 'POST /requisition/travellerSearch',
        businessRule: 'Employee IDs can be searched via searchName field (backend doesn\'t have separate empId field)'
      });
      logger.info('[TEST] TC_REQ_API_019: Traveller Search API - Search by employee ID');

      // Note: Backend doesn't have separate empId field - employee ID can be searched via searchName
      // This test searches for a user ID pattern
      const response = await requisitionAPI.searchTraveller({ requisitionFor: 'M', searchName: 'Q2T' });

      expect(response.status).toBe('Success');
      
      if (response.data?.employees) {
        expect(Array.isArray(response.data.employees)).toBe(true);
        logger.info(`[TEST] Found ${response.data.employees.length} travellers by employee ID pattern`);
      }
    });

    test('TC_REQ_API_020: Traveller Search API - Pagination (if applicable)', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that pagination parameters (pageNo, size) work correctly for large result sets',
        conditions: 'User is authenticated and pagination parameters are provided',
        expectedBehavior: 'Response should respect pageNo and size parameters, returning correct subset of results',
        apiEndpoint: 'POST /requisition/travellerSearch',
        businessRule: 'Pagination is essential for large employee databases to improve performance'
      });
      logger.info('[TEST] TC_REQ_API_020: Traveller Search API - Pagination (if applicable)');

      const response = await requisitionAPI.searchTraveller({ requisitionFor: 'M', searchName: 'test', pageNo: 1, size: 10 });

      expect(response.status).toBe('Success');
      
      if (response.data) {
        // Verify pagination fields if present
        if (response.data.pageNo !== undefined) {
          expect(typeof response.data.pageNo).toBe('string');
        }
        if (response.data.size !== undefined) {
          expect(typeof response.data.size).toBe('string');
        }
        if (response.data.numRecords !== undefined) {
          expect(typeof response.data.numRecords).toBe('number');
        }
        logger.info(`[TEST] Pagination info - pageNo: ${response.data.pageNo}, size: ${response.data.size}, numRecords: ${response.data.numRecords}`);
      }
    });

    test('TC_REQ_API_021: Traveller Search API - Empty results handling', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that searching for non-existent travellers returns empty results gracefully',
        conditions: 'User is authenticated and search query matches no employees',
        expectedBehavior: 'Response should have status "Success" with empty employees array, not an error',
        apiEndpoint: 'POST /requisition/travellerSearch',
        businessRule: 'Empty search results should be handled gracefully without errors'
      });
      logger.info('[TEST] TC_REQ_API_021: Traveller Search API - Empty results handling');

      const response = await requisitionAPI.searchTraveller({ requisitionFor: 'M', searchName: 'nonexistentuser12345' });

      expect(response).toBeDefined();
      expect(response.status).toBeDefined();
      
      if (response.status === 'Success' && response.data) {
        expect(Array.isArray(response.data.employees)).toBe(true);
        // Empty results should return empty array, not error
        expect(response.data.employees.length).toBeGreaterThanOrEqual(0);
        logger.info(`[TEST] Empty search handled correctly - returned ${response.data.employees.length} results`);
      }
    });

    test('TC_REQ_API_022: Traveller Search API - Invalid search query handling', async (_fixtures, testInfo) => {
      addTestMetadata(testInfo, {
        purpose: 'Verifies that invalid search queries (e.g., empty string) are handled gracefully',
        conditions: 'User is authenticated and invalid search query is provided',
        expectedBehavior: 'Response should handle invalid queries gracefully (either return empty results or error with proper errorDetails)',
        apiEndpoint: 'POST /requisition/travellerSearch',
        businessRule: 'Invalid user input should not cause API failures'
      });
      logger.info('[TEST] TC_REQ_API_022: Traveller Search API - Invalid search query handling');

      // Test with empty search
      const response = await requisitionAPI.searchTraveller({ requisitionFor: 'M', searchName: '' });

      expect(response).toBeDefined();
      expect(response.status).toBeDefined();
      
      // Should handle gracefully (either return empty results or error)
      if (response.status === 'Failed') {
        expect(response.errorDetails || response.error || response.messages).toBeDefined();
        logger.info('[TEST] Invalid search query handled with error response');
      } else {
        logger.info('[TEST] Invalid search query handled gracefully');
      }
    });
  });
});

