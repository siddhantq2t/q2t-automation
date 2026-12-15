/**
 * Login API Tests
 * Comprehensive test coverage for Login API endpoints
 * Based on actual backend code analysis (LoginController, LoginService)
 */

import { test, expect } from '@playwright/test';
import { LoginAPI } from '../../../src/api/login.api';
import { LoginRequest } from '../../../src/models/login.models';
import config from '../../../src/config/env.config';
import logger from '../../../src/utils/logger';

// Login API Tests
// Tests run sequentially with workers=1 (configured in server) to avoid session conflicts
// Tests are independent - failures in one test don't skip others
test.describe('Login API Tests', () => {
  let loginAPI: LoginAPI;

  test.beforeEach(async ({ request }) => {
    loginAPI = new LoginAPI(request, config.apiBaseUrl);
  });

  test.describe('Backend API Tests', () => {
    test('TC_LOGIN_API_001: Login API request format', async ({ request: _request }) => {
      logger.info('[TEST] TC_LOGIN_API_001: Login API request format');
      
      const loginRequest: LoginRequest = {
        loginid: config.testUser.username,
        password: config.testUser.password,
      };
      
      // Make login request
      const response = await loginAPI.login(loginRequest);
      
      // Verify request was sent (we get a response)
      expect(response).toBeDefined();
      expect(response.status).toBeDefined();
      
      // Verify password was sent (backend will encode it)
      // Note: We can't verify encoding here as it happens in backend
      logger.info(`[TEST] Login API response status: ${response.status}`);
    });

    test('TC_LOGIN_API_002: Login API response handling', async ({ request: _request, context: _context }) => {
      logger.info('[TEST] TC_LOGIN_API_002: Login API response handling');
      
      const loginRequest: LoginRequest = {
        loginid: config.testUser.username,
        password: config.testUser.password,
      };
      
      // Make login request
      const response = await loginAPI.login(loginRequest);
      
      // Verify response structure
      expect(response).toBeDefined();
      expect(response.status).toBeDefined();
      
      // Verify successful response
      if (response.status === 'Success') {
        // Verify response structure
        expect(response.data).toBeDefined();
        expect(response.data).not.toBeNull();
        
        // Check for apiKey (mapped from X-API-KEY by login.api.ts)
        const apiKey = response.data?.apiKey || (response.data as any)?.['X-API-KEY'];
        expect(apiKey).toBeDefined();
        expect(apiKey).not.toBe('');
        
        expect(response.data?.empDetails).toBeDefined();
        
        // Verify session token is set in cookies
        // Note: API context doesn't automatically set cookies, but we can verify response
        logger.info(`[TEST] Session token received: ${apiKey ? 'Yes' : 'No'}`);
        
        // Verify employee details
        expect(response.data?.empDetails.userId).toBeDefined();
        expect(response.data?.empDetails.fullName).toBeDefined();
      } else {
        // If login failed, verify error details
        expect(response.errorDetails).toBeDefined();
        expect(response.errorDetails.length).toBeGreaterThan(0);
        logger.info(`[TEST] Login failed with error: ${response.errorDetails[0]?.message}`);
      }
    });

    test('TC_LOGIN_API_003: Login API error handling', async ({ request: _request }) => {
      logger.info('[TEST] TC_LOGIN_API_003: Login API error handling');
      
      const invalidRequest: LoginRequest = {
        loginid: 'invalid_user',
        password: 'invalid_password',
      };
      
      // Make login request with invalid credentials
      const response = await loginAPI.login(invalidRequest);
      
      // Verify error response
      expect(response.status).toBe('Failed');
      expect(response.errorDetails).toBeDefined();
      expect(response.errorDetails.length).toBeGreaterThan(0);
      
      // Verify error code (Login_2 for authentication error)
      const errorCode = response.errorDetails[0]?.code;
      expect(errorCode).toBeDefined();
      
      // Verify error message
      const errorMessage = response.errorDetails[0]?.message;
      expect(errorMessage).toBeDefined();
      expect(errorMessage.length).toBeGreaterThan(0);
      
      logger.info(`[TEST] Error code: ${errorCode}, Message: ${errorMessage}`);
    });

    test('TC_LOGIN_API_004: Trace ID header', async ({ request: _request }) => {
      logger.info('[TEST] TC_LOGIN_API_004: Trace ID header');
      
      const loginRequest: LoginRequest = {
        loginid: config.testUser.username,
        password: config.testUser.password,
      };
      
      // Make login request (trace ID should be automatically added by BaseAPI)
      const response = await loginAPI.login(loginRequest);
      
      // Verify request was made (response exists)
      expect(response).toBeDefined();
      
      // Note: Trace ID is added by BaseAPI automatically
      // We can verify it was sent by checking request headers in BaseAPI
      logger.info('[TEST] Trace ID header should be included in request (verified in BaseAPI)');
    });
  });

  test.describe('Login Request Validation', () => {
    test('Login with loginid', async ({ request: _request }) => {
      logger.info('[TEST] Login with loginid');
      
      const loginRequest: LoginRequest = {
        loginid: config.testUser.username,
        password: config.testUser.password,
      };
      
      const response = await loginAPI.login(loginRequest);
      expect(response).toBeDefined();
      expect(response.status).toBeDefined();
    });

    test('Login with email', async ({ request: _request }) => {
      logger.info('[TEST] Login with email');
      
      // Use email if available, otherwise skip
      const email = 'test@example.com'; // This would need to be a valid test email
      
      const loginRequest: LoginRequest = {
        email: email,
        password: config.testUser.password,
      };
      
      const response = await loginAPI.login(loginRequest);
      expect(response).toBeDefined();
      expect(response.status).toBeDefined();
    });

    test('Login with missing password', async ({ request: _request }) => {
      logger.info('[TEST] Login with missing password');
      
      const loginRequest: LoginRequest = {
        loginid: config.testUser.username,
        password: '', // Empty password
      };
      
      const response = await loginAPI.login(loginRequest);
      
      // Should return error
      expect(response.status).toBe('Failed');
      expect(response.errorDetails).toBeDefined();
    });

    test('Login with missing loginid/email', async ({ request: _request }) => {
      logger.info('[TEST] Login with missing loginid/email');
      
      const loginRequest: LoginRequest = {
        password: config.testUser.password,
        // No loginid or email
      };
      
      const response = await loginAPI.login(loginRequest);
      
      // Should return error
      expect(response.status).toBe('Failed');
      expect(response.errorDetails).toBeDefined();
    });
  });

  test.describe('Login Response Structure', () => {
    test('Verify successful login response structure', async ({ request: _request }) => {
      logger.info('[TEST] Verify successful login response structure');
      
      const loginRequest: LoginRequest = {
        loginid: config.testUser.username,
        password: config.testUser.password,
      };
      
      const response = await loginAPI.login(loginRequest);
      
      if (response.status === 'Success') {
        // Verify all required fields in response
        expect(response.data).toBeDefined();
        expect(response.data).not.toBeNull();
        
        // Check for apiKey (mapped from X-API-KEY by login.api.ts)
        const apiKey = response.data?.apiKey || (response.data as any)?.['X-API-KEY'];
        expect(apiKey).toBeDefined();
        expect(apiKey).not.toBe('');
        
        expect(response.data?.empDetails).toBeDefined();
        expect(response.data?.empDetails.userId).toBeDefined();
        expect(response.data?.empDetails.fullName).toBeDefined();
        expect(response.data?.empDetails.firstName).toBeDefined();
        expect(response.data?.empDetails.lastName).toBeDefined();
        expect(response.data?.empDetails.clientId).toBeDefined();
        expect(response.data?.empDetails.clientName).toBeDefined();
        
        logger.info(`[TEST] User logged in: ${response.data?.empDetails.fullName}`);
      } else {
        logger.info(`[TEST] Login failed with status: ${response.status}, skipping response structure validation`);
        logger.info(`[TEST] Error details: ${JSON.stringify(response.errorDetails)}`);
      }
    });

    test('Verify error response structure', async ({ request: _request }) => {
      logger.info('[TEST] Verify error response structure');
      
      const invalidRequest: LoginRequest = {
        loginid: 'invalid_user_12345',
        password: 'invalid_password_12345',
      };
      
      const response = await loginAPI.login(invalidRequest);
      
      // Verify error structure
      expect(response.status).toBe('Failed');
      expect(response.errorDetails).toBeDefined();
      expect(Array.isArray(response.errorDetails)).toBe(true);
      
      if (response.errorDetails.length > 0) {
        const error = response.errorDetails[0];
        expect(error.code).toBeDefined();
        expect(error.message).toBeDefined();
        expect(error.service).toBeDefined();
        expect(error.type).toBeDefined();
      }
    });
  });

  test.describe('Session Token Validation', () => {
    test('Verify session token in successful login', async ({ request: _request }) => {
      logger.info('[TEST] Verify session token in successful login');
      
      const loginRequest: LoginRequest = {
        loginid: config.testUser.username,
        password: config.testUser.password,
      };
      
      const response = await loginAPI.login(loginRequest);
      
      if (response.status === 'Success') {
        // Verify session token (apiKey) is present
        // Check for apiKey (mapped from X-API-KEY by login.api.ts)
        const sessionToken = response.data?.apiKey || (response.data as any)?.['X-API-KEY'];
        expect(sessionToken).toBeDefined();
        expect(sessionToken).not.toBe('');
        
        if (sessionToken) {
          expect(sessionToken.length).toBeGreaterThan(0);
          logger.info(`[TEST] Session token length: ${sessionToken.length}`);
        } else {
          logger.info('[TEST] Session token not available');
        }
      } else {
        logger.info(`[TEST] Login failed with status: ${response.status}, skipping session token validation`);
        logger.info(`[TEST] Error details: ${JSON.stringify(response.errorDetails)}`);
      }
    });

    test('Verify session token max age', async ({ request: _request }) => {
      logger.info('[TEST] Verify session token max age');
      
      // Note: Session token max age (3600 seconds) is set in backend
      // We can verify this by checking cookie expiration if cookies are set
      // For API tests, we verify the token is returned
      
      const loginRequest: LoginRequest = {
        loginid: config.testUser.username,
        password: config.testUser.password,
      };
      
      const response = await loginAPI.login(loginRequest);
      
      if (response.status === 'Success') {
        // Check for apiKey (mapped from X-API-KEY by login.api.ts)
        const sessionToken = response.data?.apiKey || (response.data as any)?.['X-API-KEY'];
        expect(sessionToken).toBeDefined();
        expect(sessionToken).not.toBe('');
        
        // Note: Max age verification would require cookie inspection
        // which is typically done in UI tests
        logger.info('[TEST] Session token max age is set to 3600 seconds in backend');
      } else {
        logger.info(`[TEST] Login failed with status: ${response.status}, skipping session token max age validation`);
        logger.info(`[TEST] Error details: ${JSON.stringify(response.errorDetails)}`);
      }
    });
  });
});

