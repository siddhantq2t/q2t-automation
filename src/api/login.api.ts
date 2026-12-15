/**
 * Login API Client
 * Handles all login-related API calls
 */

import { APIRequestContext } from '@playwright/test';
import { BaseAPI } from './base.api';
import { API_ENDPOINTS } from '../config/constants';
import {
  LoginRequest,
  LoginResponse,
  VerifyOtpRequest,
  VerifyOtpResponse,
  SendOtpRequest,
  SendOtpResponse,
  ResetPasswordRequest,
  ResetPasswordResponse,
} from '../models/login.models';
import logger from '../utils/logger';

export class LoginAPI extends BaseAPI {
  constructor(request: APIRequestContext, baseURL: string, context?: any) {
    super(request, baseURL, context);
  }

  /**
   * Login API - Step 1: Username/Email validation
   * POST /login
   * 
   * Note: Password is sent in PLAIN TEXT to the BFF (q2t-apis).
   * The backend BFF does SHA-256 encoding before forwarding to Q2T Core.
   */
  async login(credentials: LoginRequest): Promise<LoginResponse> {
    // Determine if using loginid or email
    const username = credentials.loginid || credentials.email;
    logger.info(`[LOGIN API] Attempting login for user: ${username}`);
    
    // Send credentials as-is (backend will encode password)
    const response = await this.post(API_ENDPOINTS.LOGIN, credentials);
    
    // For login, both 200 (success) and 400 (auth failure) are valid responses
    // Don't validate status - let the response body tell us what happened
    const status = response.status();
    logger.info(`[LOGIN API] HTTP Status: ${status}`);
    
    const body = await this.getResponseBody<LoginResponse>(response);
    logger.info(`[LOGIN API] Response Status: ${body.status}`);
    
    // Map X-API-KEY to apiKey for convenience (backend uses X-API-KEY in JSON)
    // Backend returns: { data: { "X-API-KEY": "...", empDetails: {...} } }
    if (body.data) {
      const data = body.data as any;
      if (data['X-API-KEY'] && !data.apiKey) {
        data.apiKey = data['X-API-KEY'];
      }
    }
    
    return body;
  }

  /**
   * Verify OTP API
   * POST /login/verifyOtp
   */
  async verifyOtp(otpData: VerifyOtpRequest): Promise<VerifyOtpResponse> {
    logger.info(`[VERIFY OTP API] Verifying OTP for user: ${otpData.userName}`);
    
    const response = await this.post(API_ENDPOINTS.VERIFY_OTP, otpData);
    this.validateStatus(response, 200);
    
    const body = await this.getResponseBody<VerifyOtpResponse>(response);
    logger.info(`[VERIFY OTP API] Response Status: ${body.status}`);
    
    return body;
  }

  /**
   * Send OTP API
   * POST /login/sendOtp
   */
  async sendOtp(otpRequest: SendOtpRequest): Promise<SendOtpResponse> {
    logger.info(`[SEND OTP API] Sending OTP to user: ${otpRequest.userName}`);
    
    const response = await this.post(API_ENDPOINTS.SEND_OTP, otpRequest);
    this.validateStatus(response, 200);
    
    const body = await this.getResponseBody<SendOtpResponse>(response);
    logger.info(`[SEND OTP API] Response Status: ${body.status}`);
    
    return body;
  }

  /**
   * Reset Password API
   * POST /login/resetPassword
   */
  async resetPassword(resetData: ResetPasswordRequest): Promise<ResetPasswordResponse> {
    logger.info(`[RESET PASSWORD API] Resetting password for user: ${resetData.userName}`);
    
    const response = await this.post(API_ENDPOINTS.RESET_PASSWORD, resetData);
    this.validateStatus(response, 200);
    
    const body = await this.getResponseBody<ResetPasswordResponse>(response);
    logger.info(`[RESET PASSWORD API] Response Status: ${body.status}`);
    
    return body;
  }

  /**
   * Extract Session Token from cookies
   */
  async getSessionToken(): Promise<string | null> {
    // This will be extracted from response cookies after login
    // Implementation depends on how Playwright handles cookies
    const cookies = await this.request.storageState();
    const sessionCookie = cookies.cookies.find(c => c.name === 'Session-Token');
    return sessionCookie?.value || null;
  }
}

