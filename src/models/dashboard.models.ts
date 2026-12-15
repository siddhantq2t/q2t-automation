/**
 * Dashboard/Home Page API Models
 * Based on Corp-Q2T-CBackend HomePageController & HomePageService
 */

// Profile Response (GET /home/profile)
export interface ProfileResponse {
  status: 'Success' | 'Failed';
  data?: {
    empDetails: {
      userId: string;
      fullName: string;
      firstName: string;
      lastName: string;
      emailId: string;
      mobileNumber: string;
      clientId: string;
      clientName: string;
      isUserAppover: string;  // 'Y' or 'N'
      profileInfoComplete: string;
    };
    cookies?: any[];
  };
  errorDetails: any[];
}

// Incomplete Request Response (GET /home/inCompleteRequest)
export interface IncompleteRequestResponse {
  status: 'Success' | 'Failed';
  data?: {
    incompleteRequest: any;  // Can be boolean or object depending on state
    requestId?: string;
    tripPurpose?: string;
    fromCity?: string;
    toCity?: string;
    travelDate?: string;
    services?: string[];
  };
  errorDetails: any[];
}

// My Trips Query Parameters
export interface MyTripsQuery {
  tripStatus?: string;   // 'upcoming' | 'ongoing' | 'past'
  tripPurpose?: string;  // 'official' | 'personal'
  pageNo?: number;
  size?: number;
}

// My Trips Response (GET /home/myTrips)
export interface MyTripsResponse {
  status: 'Success' | 'Failed';
  data?: {
    trips: TripItem[];
    totalCount: number;
    hasMore: boolean;
  };
  errorDetails: any[];
}

export interface TripItem {
  tripId: string;
  requestId: string;
  tripPurpose: string;
  fromCity: string;
  toCity: string;
  travelDate: string;
  returnDate?: string;
  status: string;
  services: string[];
}

// Trip Requests Query Parameters
export interface TripRequestsQuery {
  view?: string;          // 'listing' | 'detail'
  requestState?: string;  // 'pending' | 'approved' | 'rejected'
  pageNo?: number;
  size?: number;
}

// Trip Requests Response (GET /home/tripRequestsNew)
export interface TripRequestsResponse {
  status: 'Success' | 'Failed';
  data?: {
    headerName: string;
    isApprover: boolean;
    requestTabDetails: Array<{
      displayName: string;
      requests: any[];
    }>;
  };
  errorDetails: any[];
}

export interface RequestItem {
  requestId: string;
  travelerName: string;
  fromCity: string;
  toCity: string;
  travelDate: string;
  purpose: string;
  status: string;
  requestedOn: string;
}

// Approve Request (POST /home/approve)
export interface ApproveRequest {
  requestId: string;
  comments?: string;
}

export interface ApproveResponse {
  status: 'Success' | 'Failed';
  message?: string;
  errorDetails: any[];
}

// Reject Request (POST /home/reject)
export interface RejectRequest {
  requestId: string;
  rejectReason: string;  // 5-100 characters (validated backend)
}

export interface RejectResponse {
  status: 'Success' | 'Failed';
  message?: string;
  errorDetails: any[];
}

// Notifications Response (GET /home/notifications)
// Based on NotificationResponse.java: header, tabs, data
// Based on NotificationResponseProcessor.java: transforms BE response
export interface NotificationsResponse {
  status: 'Success' | 'Failed';
  data?: {
    header: string;  // "Notifications"
    tabs: Tab[];     // List of tabs with id, label, count
    data: NotificationData;  // Contains tab1 and/or tab2
  };
  errorDetails: any[];
}

export interface Tab {
  id: string;      // "tab1", "tab2"
  label: string;    // "PENDING FOR CONFIRMATION", "OTHERS"
  count: number;    // Number of cards in this tab
}

export interface NotificationData {
  tab1?: TabData;  // Optional: PENDING FOR CONFIRMATION tab
  tab2?: TabData;  // Optional: OTHERS tab
}

export interface TabData {
  type: string;           // "PENDING FOR CONFIRMATION" or "OTHERS"
  cardData: CardData[];  // List of notification cards
}

export interface CardData {
  type: string;                    // "Air", "Accommodation", "Rail", "Visa"
  service: string;                  // Service name
  refNo: string;                    // Reference number
  header: {
    heading: string;                // Sector/route
    expired: boolean;                // Whether expired
    tooltipMsg?: string;            // Tooltip message
  };
  reasonForDecline?: {
    isReasonDisplay: boolean;
    statusList: Array<{
      value: string;
      label: string;
    }>;
  };
  details: {
    requestNo?: string;
    refNo?: string;
    departureFrom?: string;
    arrivalTo?: string;
    pnr?: string;
    travellers?: string;
    flightDetails?: string;
    flightNo?: string;
    departure?: string;
    arrival?: string;
    trainDetails?: string;
    country?: string;
    visaType?: string;
    entry?: string;
    city?: string;
    hotelName?: string;
    checkIn?: string;
    checkOut?: string;
  };
  dailyBookingDetails?: Array<{
    dayRefNo: string;
    time: string;
    day: string;  // "DAY 01", "DAY 02", etc.
  }>;
}

