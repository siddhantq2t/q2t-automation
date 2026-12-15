/**
 * Login API Request/Response Models
 * Based on Corp-Q2T-CBackend LoginRequestModel & LoginResponseModel
 */

export interface LoginRequest {
  loginid?: string;      // Employee ID or username
  email?: string;        // Email (alternative to loginid)
  password: string;      // Password (will be SHA-256 encoded)
  rememberMe?: boolean;
}

export interface LoginResponse {
  status: 'Success' | 'Failed' | 'Error';
  data?: {
    'X-API-KEY'?: string;  // Session token/API key (from backend @JsonProperty)
    apiKey?: string;  // Alias for X-API-KEY for convenience
    empDetails: {
      userId: string;
      fullName: string;
      firstName: string;
      lastName: string;
      emailId: string;
      mobileNumber: string;
      gender: string;
      dob: string;
      initials: string;
      clientId: string;
      clientName: string;
      clientLogo: string;
      isUserAppover: string;
      profileInfoComplete: string;
      productTour: boolean;
      userImage: string;
      userVersion: string;
    };
    loginRedirectionLink: string;
  };
  errorDetails: Array<{
    code: string;
    message: string;
    service: string;
    type: string;
    popupToBeShown: boolean;
    downStreamErrorDetails?: Array<{
      code: string;
      fieldName: string;
      message: string;
      service: string;
      type: string;
    }>;
  }>;
}

export interface VerifyOtpRequest {
  userName: string;
  otp: string;
}

export interface VerifyOtpResponse {
  status: 'SUCCESS' | 'FAILED' | 'ERROR';
  message: string;
  data?: {
    employeeId: number;
    sessionToken: string;
  };
}

export interface SendOtpRequest {
  userName: string;
}

export interface SendOtpResponse {
  status: 'SUCCESS' | 'FAILED' | 'ERROR';
  message: string;
}

export interface ResetPasswordRequest {
  userName: string;
  newPassword: string;
  confirmPassword: string;
  otp: string;
}

export interface ResetPasswordResponse {
  status: 'SUCCESS' | 'FAILED' | 'ERROR';
  message: string;
}

