/**
 * Travel Requisition API Client
 * Based on q2t-apis/src/main/java/com/corp/q2t/apis/controller/RequisitionController.java
 */

import { APIRequestContext } from '@playwright/test';
import { BaseAPI } from './base.api';
import { API_ENDPOINTS } from '../config/constants';
import {
  TravelInfoResponse,
  TravellerSearchRequest,
  TravellerSearchResponse,
  SaveRequisitionRequest,
  SaveRequisitionResponse,
  AddServicesResponse,
} from '../models/requisition.models';
import logger from '../utils/logger';

export class RequisitionAPI extends BaseAPI {
  constructor(request: APIRequestContext, baseURL: string, context?: any) {
    super(request, baseURL, context);
  }

  /**
   * Get Travel Info
   * GET /requisition/travelInfo
   * Returns booking options, trip types, and field configuration
   */
  async getTravelInfo(): Promise<TravelInfoResponse> {
    logger.info('[REQUISITION API] Fetching travel info');
    
    const response = await this.get(API_ENDPOINTS.TRAVEL_INFO);
    const status = response.status();
    logger.info(`[REQUISITION API] Travel info response status: ${status}`);
    
    const body = await this.getResponseBody<TravelInfoResponse>(response);
    return body;
  }

  /**
   * Search Traveller
   * POST /requisition/travellerSearch
   * Search for travelers by name, email, or employee ID
   */
  async searchTraveller(searchData: TravellerSearchRequest): Promise<TravellerSearchResponse> {
    logger.info(`[REQUISITION API] Searching traveller: ${JSON.stringify(searchData)}`);
    
    const response = await this.post(API_ENDPOINTS.TRAVELLER_SEARCH, searchData);
    const status = response.status();
    logger.info(`[REQUISITION API] Traveller search response status: ${status}`);
    
    const body = await this.getResponseBody<TravellerSearchResponse>(response);
    return body;
  }

  /**
   * Add Services
   * POST /requisition/addServices
   * Get available LOB services for the trip
   */
  async addServices(data: any): Promise<AddServicesResponse> {
    logger.info('[REQUISITION API] Fetching available services');
    
    const response = await this.post(API_ENDPOINTS.ADD_SERVICES, data);
    const status = response.status();
    logger.info(`[REQUISITION API] Add services response status: ${status}`);
    
    const body = await this.getResponseBody<AddServicesResponse>(response);
    return body;
  }

  /**
   * Save Requisition
   * POST /requisition/save
   * Saves travel requisition and returns redirection URLs for booking
   */
  async saveRequisition(data: SaveRequisitionRequest): Promise<SaveRequisitionResponse> {
    logger.info('[REQUISITION API] Saving requisition');
    logger.info(`[REQUISITION API] Request data: ${JSON.stringify(data)}`);
    
    const response = await this.post(API_ENDPOINTS.SAVE_REQUISITION, data);
    const status = response.status();
    logger.info(`[REQUISITION API] Save response status: ${status}`);
    
    const body = await this.getResponseBody<SaveRequisitionResponse>(response);
    
    if (body.data?.reqNo) {
      logger.info(`[REQUISITION API] Request created: ${body.data.reqNo}`);
    }
    
    return body;
  }

  /**
   * Search Place (Autocomplete)
   * GET /requisition/searchPlace
   * Returns city/airport suggestions for autocomplete
   */
  async searchPlace(query: string, type: string = 'AIR'): Promise<any> {
    logger.info(`[REQUISITION API] Searching place: ${query}, type: ${type}`);
    
    const endpoint = `${API_ENDPOINTS.SEARCH_PLACE}?query=${encodeURIComponent(query)}&type=${type}`;
    const response = await this.get(endpoint);
    const status = response.status();
    logger.info(`[REQUISITION API] Search place response status: ${status}`);
    
    const body = await this.getResponseBody<any>(response);
    return body;
  }
}

