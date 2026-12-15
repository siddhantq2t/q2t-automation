/**
 * Application Constants
 * Common constants used across the framework
 */

export const ROUTES = {
  LOGIN: '/login/',
  HOME: '/home',
  DASHBOARD: '/home',
  CREATE_REQUEST: '/createRequest',
  CREATE_ITINERARY: '/createItinerary',
  REQUEST_DETAILS: '/requestDetails',
  MY_TRIPS: '/myTrips',
  REQUESTS: '/requests',
} as const;

export const API_ENDPOINTS = {
  // Login APIs
  LOGIN: '/login',
  VERIFY_OTP: '/login/verifyOtp',
  SEND_OTP: '/login/sendOtp',
  RESET_PASSWORD: '/login/resetPassword',
  
  // Home/Dashboard APIs
  PROFILE: '/home/profile',
  MY_TRIPS: '/home/myTrips',
  TRIP_REQUESTS: '/home/tripRequestsNew',
  INCOMPLETE_REQUEST: '/home/inCompleteRequest',
  APPROVE: '/home/approve',
  REJECT: '/home/reject',
  REMIND: '/home/remind',
  NOTIFICATIONS: '/home/notifications',
  
  // Requisition APIs
  TRAVEL_INFO: '/requisition/travelInfo',
  TRAVELLER_SEARCH: '/requisition/travellerSearch',
  SEARCH_PLACE: '/requisition/searchPlace',
  SAVE_REQUISITION: '/requisition/save',
  ADD_SERVICES: '/requisition/addServices',
  SAVE_PASSPORT_DETAILS: '/requisition/savePassportDetails',
  SUBMIT_REQUEST: '/requisition/submit',
  REVIEW_FORM: '/requisition/reviewForm',
  REQUEST_DETAILS: '/requisition/requestDetails',
  FUNNEL_LISTING_TEMPLATE: '/api/v1/listing/flights/template',
  FUNNEL_SEARCH_STREAM: '/api/v1/search-stream/flights/component',
  FUNNEL_SELECT_COMBO: '/api/v1/select-combo/flights/component',
  FUNNEL_REVIEW_STREAM: '/api/v1/review-stream/flights/component',
  FUNNEL_TRAVELLER_FORM: '/api/v1/traveller-form/get-details/flights/component',
  FUNNEL_TRAVELLER_VALIDATE: '/api/v1/traveller-form/validate/flights/component',
  FUNNEL_SELECT_SEAT: '/api/v1/review/flights/select',
  FUNNEL_ADD_TO_ITINERARY: '/api/v1/review/flights/add-to-itinerary',

  // B2B Hotels funnel (B2B-Hotels-CBackend + hotel-funnel-ui)
  HOTEL_FUNNEL_LISTING_TEMPLATE: '/api/v1/listing/template',
  HOTEL_FUNNEL_DETAILS_TEMPLATE: '/api/v1/details/template',
  HOTEL_FUNNEL_REVIEW_TEMPLATE: '/api/v1/review/template',
  HOTEL_FUNNEL_ADD_TO_ITINERARY: '/api/v1/add-to-itinerary',
  HOTEL_FUNNEL_SEARCH: '/api/v1/search-hotels',
  HOTEL_FUNNEL_REVIEW_COMPONENT: '/api/v1/review-component',
  HOTEL_FUNNEL_HOTEL_DETAILS: '/api/v1/hotel-details',

  // MyBiz funnel redirect (FlightFunnelRedirectionController)
  FUNNEL_MYBIZ_REDIRECT: '/funnelRedirect/myBizRedirect',
} as const;

export const COOKIES = {
  SESSION_TOKEN: 'Session-Token',
} as const;

export const HEADERS = {
  CONTENT_TYPE: 'Content-Type',
  TRACE_ID: 'X-Q2T-Request-Id',
  APPLICATION_JSON: 'application/json',
} as const;

export const LOB_SERVICES = {
  FLIGHT: 'air',
  HOTEL: 'accommodation',
  CAB: 'cab',
  TRAIN: 'rail',
  BUS: 'bus',
  VISA: 'visa',
  FOREX: 'forex',
  INSURANCE: 'insurance',
} as const;

export const TRAVEL_TYPES = {
  DOMESTIC: 'D',
  INTERNATIONAL: 'I',
} as const;

export const BOOKING_FOR = {
  MYSELF: 'M',
  OTHERS: 'O',
  BOTH: 'B',
} as const;

export const TRIP_TYPES = {
  ONE_WAY: 'O',
  ROUND_TRIP: 'R',
  MULTI_CITY: 'M',
} as const;

export const REQUEST_STATUS = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  PENDING_APPROVAL: 'Pending Approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
} as const;

export const RESPONSE_STATUS = {
  SUCCESS: 'Success',
  FAILED: 'Failed',
  ERROR: 'Error',
} as const;

