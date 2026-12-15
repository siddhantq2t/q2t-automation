/**
 * Base API Client
 * Provides common HTTP methods with trace ID and error handling
 */

import { APIRequestContext } from '@playwright/test';
import { v4 as uuidv4 } from 'uuid';
import { HEADERS } from '../config/constants';
import logger from '../utils/logger';

export class BaseAPI {
  protected request: APIRequestContext;
  protected baseURL: string;
  protected context: any; // Browser context for getting cookies

  constructor(request: APIRequestContext, baseURL: string, context?: any) {
    this.request = request;
    this.baseURL = baseURL;
    this.context = context;
  }
  
  /**
   * Get cookies from browser context and format as Cookie header
   */
  protected async getCookieHeader(): Promise<string> {
    if (!this.context) {
      return '';
    }
    
    try {
      const cookies = await this.context.cookies();
      return cookies.map((c: any) => `${c.name}=${c.value}`).join('; ');
    } catch (error) {
      logger.warn(`[BASE API] Could not get cookies from context: ${error}`);
      return '';
    }
  }

  /**
   * Generate unique trace ID for request tracking
   */
  protected generateTraceId(): string {
    return uuidv4();
  }

  /**
   * GET request with automatic 403 retry and re-authentication
   */
  protected async get(endpoint: string, options: any = {}, retryOn403: boolean = true) {
    const traceId = this.generateTraceId();
    
    logger.info(`[API GET] ${endpoint} | TraceId: ${traceId}`);
    
    // Get cookies from browser context and add to headers
    const cookieHeader = await this.getCookieHeader();
    const headers: any = {
      [HEADERS.TRACE_ID]: traceId,
      [HEADERS.CONTENT_TYPE]: HEADERS.APPLICATION_JSON,
      ...options.headers,
    };
    if (cookieHeader) {
      headers['Cookie'] = cookieHeader;
    }
    
    let response = await this.request.get(`${this.baseURL}${endpoint}`, {
      ...options,
      headers,
    });

    const status = response.status();
    logger.info(`[API GET RESPONSE] ${endpoint} | Status: ${status}`);
    
    // Handle 403 Forbidden - session token might be invalid
    // Automatically re-authenticate and retry once
    if (status === 403 && retryOn403) {
      logger.warn(`[API GET] ${endpoint} returned 403 - session may be invalid, attempting re-authentication...`);
      
      // Import here to avoid circular dependency
      const { ensureLoggedInAPI, clearSessionCache, getCurrentBrowserContext } = await import('../utils/auth-helper');
      
      // Clear session cache to force re-validation
      clearSessionCache();
      
      // Get context from options or use stored context from ensureLoggedInAPI
      const context = (options as any).context || getCurrentBrowserContext();
      
      // Force re-authentication (bypass grace period) since we got a 403
      // This ensures we actually re-authenticate even if login happened recently
      const loggedIn = await ensureLoggedInAPI(this.request, context, true);
      if (loggedIn) {
        logger.info(`[API GET] ${endpoint} - Re-authentication successful, retrying request...`);
        // Get fresh cookies after re-authentication
        const retryCookieHeader = await this.getCookieHeader();
        const retryHeaders: any = {
          [HEADERS.TRACE_ID]: this.generateTraceId(), // New trace ID for retry
          [HEADERS.CONTENT_TYPE]: HEADERS.APPLICATION_JSON,
          ...options.headers,
        };
        if (retryCookieHeader) {
          retryHeaders['Cookie'] = retryCookieHeader;
        }
        // Retry the request once after re-authentication
        response = await this.request.get(`${this.baseURL}${endpoint}`, {
          ...options,
          headers: retryHeaders,
        });
        logger.info(`[API GET RESPONSE] ${endpoint} | Status after retry: ${response.status()}`);
      } else {
        logger.error(`[API GET] ${endpoint} - Re-authentication failed, returning original 403 response`);
      }
    }
    
    return response;
  }

  /**
   * POST request with automatic 403 retry and re-authentication
   */
  protected async post(endpoint: string, data: any, options: any = {}, retryOn403: boolean = true) {
    const traceId = this.generateTraceId();
    
    logger.info(`[API POST] ${endpoint} | TraceId: ${traceId} | Payload: ${JSON.stringify(data)}`);
    
    // Get cookies from browser context and add to headers
    const cookieHeader = await this.getCookieHeader();
    const headers: any = {
      [HEADERS.TRACE_ID]: traceId,
      [HEADERS.CONTENT_TYPE]: HEADERS.APPLICATION_JSON,
      ...options.headers,
    };
    if (cookieHeader) {
      headers['Cookie'] = cookieHeader;
    }
    
    let response = await this.request.post(`${this.baseURL}${endpoint}`, {
      data,
      ...options,
      headers,
    });

    const status = response.status();
    logger.info(`[API POST RESPONSE] ${endpoint} | Status: ${status}`);
    
    // Handle 403 Forbidden - session token might be invalid
    // Automatically re-authenticate and retry once
    if (status === 403 && retryOn403) {
      logger.warn(`[API POST] ${endpoint} returned 403 - session may be invalid, attempting re-authentication...`);
      
      // Import here to avoid circular dependency
      const { ensureLoggedInAPI, clearSessionCache, getCurrentBrowserContext } = await import('../utils/auth-helper');
      
      // Clear session cache to force re-validation
      clearSessionCache();
      
      // Get context from options or use stored context from ensureLoggedInAPI
      const context = (options as any).context || getCurrentBrowserContext();
      
      // Force re-authentication (bypass grace period) since we got a 403
      // This ensures we actually re-authenticate even if login happened recently
      const loggedIn = await ensureLoggedInAPI(this.request, context, true);
      if (loggedIn) {
        logger.info(`[API POST] ${endpoint} - Re-authentication successful, retrying request...`);
        // Get fresh cookies after re-authentication
        const retryCookieHeader = await this.getCookieHeader();
        const retryHeaders: any = {
          [HEADERS.TRACE_ID]: this.generateTraceId(), // New trace ID for retry
          [HEADERS.CONTENT_TYPE]: HEADERS.APPLICATION_JSON,
          ...options.headers,
        };
        if (retryCookieHeader) {
          retryHeaders['Cookie'] = retryCookieHeader;
        }
        // Retry the request once after re-authentication
        response = await this.request.post(`${this.baseURL}${endpoint}`, {
          data,
          ...options,
          headers: retryHeaders,
        });
        logger.info(`[API POST RESPONSE] ${endpoint} | Status after retry: ${response.status()}`);
      } else {
        logger.error(`[API POST] ${endpoint} - Re-authentication failed, returning original 403 response`);
      }
    }
    
    return response;
  }

  /**
   * PUT request
   */
  protected async put(endpoint: string, data: any, options: any = {}) {
    const traceId = this.generateTraceId();
    
    logger.info(`[API PUT] ${endpoint} | TraceId: ${traceId}`);
    
    const response = await this.request.put(`${this.baseURL}${endpoint}`, {
      data,
      ...options,
      headers: {
        [HEADERS.TRACE_ID]: traceId,
        [HEADERS.CONTENT_TYPE]: HEADERS.APPLICATION_JSON,
        ...options.headers,
      },
    });

    logger.info(`[API PUT RESPONSE] ${endpoint} | Status: ${response.status()}`);
    
    return response;
  }

  /**
   * DELETE request
   */
  protected async delete(endpoint: string, options: any = {}) {
    const traceId = this.generateTraceId();
    
    logger.info(`[API DELETE] ${endpoint} | TraceId: ${traceId}`);
    
    const response = await this.request.delete(`${this.baseURL}${endpoint}`, {
      ...options,
      headers: {
        [HEADERS.TRACE_ID]: traceId,
        [HEADERS.CONTENT_TYPE]: HEADERS.APPLICATION_JSON,
        ...options.headers,
      },
    });

    logger.info(`[API DELETE RESPONSE] ${endpoint} | Status: ${response.status()}`);
    
    return response;
  }

  /**
   * Extract response body as JSON
   */
  protected async getResponseBody<T>(response: any): Promise<T> {
    try {
      const contentType = response.headers()['content-type'] || '';
      
      // If not JSON, return text body wrapped in error structure
      if (!contentType.includes('application/json')) {
        const textBody = await response.text();
        logger.warn(`Non-JSON response received (${contentType}): ${textBody.substring(0, 200)}`);
        
        // Return a generic error structure
        return {
          status: 'Failed',
          errorDetails: [{
            message: `Non-JSON response: ${textBody.substring(0, 100)}`,
            code: response.status().toString(),
            type: 'PARSE_ERROR'
          }],
          httpStatusCode: response.status()
        } as unknown as T;
      }
      
      return await response.json();
    } catch (error) {
      logger.error(`Failed to parse response body: ${error}`);
      throw error;
    }
  }

  /**
   * Validate response status
   */
  protected validateStatus(response: any, expectedStatus: number = 200): void {
    const actualStatus = response.status();
    if (actualStatus !== expectedStatus) {
      logger.error(`Expected status ${expectedStatus}, got ${actualStatus}`);
      throw new Error(`API call failed with status ${actualStatus}`);
    }
  }
}

