/**
 * Dashboard/Home API Client
 * Based on q2t-apis/src/main/java/com/corp/q2t/apis/controller/HomePageController.java
 */

import { APIRequestContext } from '@playwright/test';
import { BaseAPI } from './base.api';
import { API_ENDPOINTS } from '../config/constants';
import {
  ProfileResponse,
  IncompleteRequestResponse,
  MyTripsQuery,
  MyTripsResponse,
  TripRequestsQuery,
  TripRequestsResponse,
  ApproveRequest,
  ApproveResponse,
  RejectRequest,
  RejectResponse,
  NotificationsResponse,
} from '../models/dashboard.models';
import logger from '../utils/logger';

export class DashboardAPI extends BaseAPI {
  constructor(request: APIRequestContext, baseURL: string, context?: any) {
    super(request, baseURL, context);
  }

  /**
   * Get User Profile
   * GET /home/profile
   * Requires Session-Token cookie (auth)
   */
  async getProfile(): Promise<ProfileResponse> {
    logger.info('[DASHBOARD API] Fetching user profile');
    
    const response = await this.get(API_ENDPOINTS.PROFILE);
    const status = response.status();
    logger.info(`[DASHBOARD API] Profile response status: ${status}`);
    
    const body = await this.getResponseBody<ProfileResponse>(response);
    return body;
  }

  /**
   * Get Incomplete Request
   * GET /home/inCompleteRequest
   * Shows if user has any incomplete travel request
   */
  async getIncompleteRequest(): Promise<IncompleteRequestResponse> {
    logger.info('[DASHBOARD API] Fetching incomplete request');
    
    const response = await this.get(API_ENDPOINTS.INCOMPLETE_REQUEST);
    const status = response.status();
    logger.info(`[DASHBOARD API] Incomplete request status: ${status}`);
    
    const body = await this.getResponseBody<IncompleteRequestResponse>(response);
    return body;
  }

  /**
   * Get My Trips
   * GET /home/myTrips
   * Query params: tripStatus, tripPurpose, pageNo, size
   */
  async getMyTrips(query?: MyTripsQuery): Promise<MyTripsResponse> {
    logger.info(`[DASHBOARD API] Fetching my trips with query: ${JSON.stringify(query)}`);
    
    // Build query string
    const params = new URLSearchParams();
    if (query?.tripStatus) params.append('tripStatus', query.tripStatus);
    if (query?.tripPurpose) params.append('tripPurpose', query.tripPurpose);
    if (query?.pageNo) params.append('pageNo', query.pageNo.toString());
    if (query?.size) params.append('size', query.size.toString());
    
    const endpoint = params.toString() 
      ? `${API_ENDPOINTS.MY_TRIPS}?${params.toString()}`
      : API_ENDPOINTS.MY_TRIPS;
    
    const response = await this.get(endpoint);
    const status = response.status();
    logger.info(`[DASHBOARD API] My trips response status: ${status}`);
    
    const body = await this.getResponseBody<MyTripsResponse>(response);
    return body;
  }

  /**
   * Get Trip Requests (Pending Approvals)
   * GET /home/tripRequestsNew
   * Query params: view, requestState, pageNo, size
   */
  async getTripRequests(query?: TripRequestsQuery): Promise<TripRequestsResponse> {
    logger.info(`[DASHBOARD API] Fetching trip requests with query: ${JSON.stringify(query)}`);
    
    // Build query string
    const params = new URLSearchParams();
    if (query?.view) params.append('view', query.view);
    if (query?.requestState) params.append('requestState', query.requestState);
    if (query?.pageNo) params.append('pageNo', query.pageNo.toString());
    if (query?.size) params.append('size', query.size.toString());
    
    const endpoint = params.toString()
      ? `${API_ENDPOINTS.TRIP_REQUESTS}?${params.toString()}`
      : API_ENDPOINTS.TRIP_REQUESTS;
    
    const response = await this.get(endpoint);
    const status = response.status();
    logger.info(`[DASHBOARD API] Trip requests response status: ${status}`);
    
    const body = await this.getResponseBody<TripRequestsResponse>(response);
    return body;
  }

  /**
   * Approve Request
   * POST /home/approve
   * Approves a pending travel request
   */
  async approveRequest(data: ApproveRequest): Promise<ApproveResponse> {
    logger.info(`[DASHBOARD API] Approving request: ${data.requestId}`);
    
    const response = await this.post(API_ENDPOINTS.APPROVE, data);
    const status = response.status();
    logger.info(`[DASHBOARD API] Approve response status: ${status}`);
    
    const body = await this.getResponseBody<ApproveResponse>(response);
    return body;
  }

  /**
   * Reject Request
   * POST /home/reject
   * Rejects a pending travel request (requires reason 5-100 chars)
   */
  async rejectRequest(data: RejectRequest): Promise<RejectResponse> {
    logger.info(`[DASHBOARD API] Rejecting request: ${data.requestId}`);
    
    // Validate reject reason length (5-100 chars as per backend validation)
    if (data.rejectReason.length < 5 || data.rejectReason.length > 100) {
      throw new Error('Reject reason must be between 5 and 100 characters');
    }
    
    const response = await this.post(API_ENDPOINTS.REJECT, data);
    const status = response.status();
    logger.info(`[DASHBOARD API] Reject response status: ${status}`);
    
    const body = await this.getResponseBody<RejectResponse>(response);
    return body;
  }

  /**
   * Get Notifications
   * GET /home/notifications
   * Fetches user notifications
   */
  async getNotifications(): Promise<NotificationsResponse> {
    logger.info('[DASHBOARD API] Fetching notifications');
    
    const response = await this.get(API_ENDPOINTS.NOTIFICATIONS);
    const status = response.status();
    logger.info(`[DASHBOARD API] Notifications response status: ${status}`);
    
    const body = await this.getResponseBody<NotificationsResponse>(response);
    return body;
  }
}

