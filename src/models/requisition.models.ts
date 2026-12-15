/**
 * Travel Requisition API Models
 * Based on Corp-Q2T-CBackend RequisitionController & RequisitionService
 */

// Travel Info Response (GET /requisition/travelInfo)
// Based on BETravellerInfoResponseModel -> BETravelInfo
export interface TravelInfoResponse {
  status: 'Success' | 'Failed';
  data?: {
    travelInfo: {
      reqBeingModified?: boolean;
      reqisitionType?: string;
      lastReqData?: string;
      travelGeography: string[]; // ['D', 'I'] - Always present
      tripTypeRequired: boolean; // Always present
      isTripWithRange: boolean; // Always present
      enablePastDates?: boolean;
      isAdmin?: boolean;
      nonAir?: boolean;
      requisitionFor: BEFieldInfoModel[]; // Always present (Booking For options)
      eventNames?: BEFieldInfoModel[]; // Conditionally present
      tripTypes?: BEFieldInfoModel[]; // Conditionally present
      pastDateRange?: number;
      fieldsEditable?: boolean;
      fieldsEditInfo?: BETravelFieldEditInfo;
      canAddGuest?: boolean; // Always present
    };
  };
  errorDetails?: any[];
  messages?: any[];
  error?: string;
}

// BEFieldInfoModel - Based on backend model
export interface BEFieldInfoModel {
  name?: string;
  key?: string;
  id?: string;
  value?: string;
  label?: string;
  maxPassenegers?: number; // Note: typo in backend (Passenegers)
  showTripType?: boolean;
  notifyTxt?: string;
  isDefault?: boolean;
  [key: string]: any; // Allow other fields
}

// BETravelFieldEditInfo - Field editability info
export interface BETravelFieldEditInfo {
  addedTravellerList?: boolean;
  bookingFor?: boolean;
  travelType?: boolean;
  dateRange?: boolean;
  tripType?: boolean;
  [key: string]: any;
}

// Traveller Search Request (POST /requisition/travellerSearch)
// Based on TravellerSearchRequestModel.java
export interface TravellerSearchRequest {
  requisitionFor: string; // Required: 'M' (MySelf), 'O' (Others), 'B' (Business Group)
  searchName?: string; // Search by name (not 'name')
  searchEmail?: string; // Search by email (not 'emailId')
  tripType?: string; // Optional: Trip type value
  eventID?: string; // Optional: Event ID for event bookings
  pageNo?: number; // Optional: Page number (default: 0)
  size?: number; // Optional: Page size (default: TRAVELLER_SEARCH_SIZE)
}

// Traveller Search Response - Based on BETravellerSearchResponseModel
export interface TravellerSearchResponse {
  status: 'Success' | 'Failed';
  data?: {
    employees: BETravellerInfoModel[];
    numRecords?: number;
    pageNo?: string;
    size?: string;
  };
  errorDetails?: any[];
  messages?: any[];
  error?: string;
}

// BETravellerInfoModel - Based on backend model
export interface BETravellerInfoModel {
  userID: string;
  empName: string;
  empEmailId?: string;
  empAge?: string;
  profileComplete?: boolean;
  canBeEdited?: boolean;
  canBeDeleted?: boolean;
  showMenu?: boolean;
  isConsultant?: boolean;
  policyApplied?: boolean;
  [key: string]: any;
}

// Traveler Model (simplified for test usage)
export interface Traveller {
  userId: string;
  fullName: string;
  emailId: string;
  mobileNumber?: string;
  designation?: string;
  department?: string;
}

// Traveler Info Model  
export interface TravellerInfo {
  travelType: 'D' | 'I';  // Domestic or International
  bookingFor: 'M' | 'O' | 'B';  // MySelf, Others, Both
  tripType: 'O' | 'R' | 'M';  // OneWay, RoundTrip, MultiCity
  travellers: Traveller[];
  dateRange: {
    startDate: string;
    returnDate?: string;
  };
  passportData?: PassportData;
}

// Passport Data
export interface PassportData {
  passportNumber?: string;
  issueDate?: string;
  expiryDate?: string;
  placeOfIssue?: string;
}

// LOB Widget Data Models
export interface FlightSearchData {
  from: string;
  to: string;
  departureDate: string;
  returnDate?: string;
  class?: string;
  stops?: string;
}

export interface HotelSearchData {
  city: string;
  checkIn: string;
  checkOut: string;
  rooms?: number;
  guests?: number;
}

export interface CabSearchData {
  pickupLocation: string;
  dropLocation: string;
  pickupDate: string;
  pickupTime: string;
  cabType?: string;
}

// All LOBs Widget Data
export interface AllLobsWidgetData {
  air?: {
    searchData: FlightSearchData;
    selected: boolean;
  };
  accommodation?: {
    searchData: HotelSearchData;
    selected: boolean;
  };
  cab?: {
    searchData: CabSearchData;
    selected: boolean;
  };
}

// Save Request (POST /requisition/save)
export interface SaveRequisitionRequest {
  tripNo?: string;  // For updates
  clTripNo?: string;
  travelerInformation: TravellerInfo;
  lob: AllLobsWidgetData;
  reqType?: string;
}

// Save Response
export interface SaveRequisitionResponse {
  status: 'Success' | 'Failed';
  data?: {
    reqNo: string;  // Generated request number
    rdbSection?: {
      air?: string;
      accommodation?: string;
      cab?: string;
      mmtAirRedirect?: boolean | { official?: { domestic?: boolean; intl?: boolean } };
      redirectFormData?: {
        tripId?: string;
        serviceId?: string;
        flowType?: string;
        failureRedirect?: string;
        isForwardFlow?: boolean;
      };
    };
    validated?: boolean;
    notification?: {
      message: string;
      type: string;
    };
  };
  errorDetails: any[];
}

// Add Services Response (POST /requisition/addServices)
// Based on CAddServiceResponseModel.java
export interface AddServicesResponse {
  status: 'Success' | 'Failed';
  data?: {
    travelerInformation?: any;
    popup?: any;
    lob?: {
      air?: BELobRequestDetailModel;
      accommodation?: BELobRequestDetailModel;
      cab?: BELobRequestDetailModel;
      rail?: BELobRequestDetailModel;
      bus?: BELobRequestDetailModel;
      forex?: BELobRequestDetailModel;
      visa?: BELobRequestDetailModel;
      insurance?: BELobRequestDetailModel;
      [key: string]: BELobRequestDetailModel | undefined;
    };
    clTripNo?: string;
    reqNo?: string;
    origTripNo?: string;
    reqBeingModified?: boolean;
    reqisitionType?: string;
  };
  errorDetails?: any[];
  messages?: any[];
  error?: string;
}

// BELobRequestDetailModel - Based on backend model
export interface BELobRequestDetailModel {
  showLob?: boolean;
  quickBooking?: boolean;
  autoBooking?: boolean;
  selectNeeded?: boolean;
  onlineBooking?: boolean;
  editable?: boolean;
  widget?: any;
  widgetData?: any;
  reasonOfNotShowing?: string;
  policyMsg?: string;
  declarations?: any;
  selfArranged?: any;
  btnActionConfig?: {
    editAddBtn?: {
      hide?: boolean;
    };
  };
  skipValidation?: boolean;
}

