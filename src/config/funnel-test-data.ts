import { T } from './timeouts';
/**
 * Funnel E2E static inputs (credentials in env.config).
 *
 * Traveller field rules: B2B-Flights-CBackend paxWiseTravellerForm.fieldConfigs
 * UI components: B2B-Shopfront funnel-ui/TravelerForm + RHFComponents
 */

export const FUNNEL_INT_SANITY = {
  tripDaysAhead: 10,
  flightDaysAhead: 10,
  /** Q2T createRequest — when isTripWithRange=true (DateSelect.js) */
  createRequest: {
    tripStartDaysAhead: 10,
    tripEndDaysAhead: 11,
  },
  route: {
    from: { search: 'Kolkata', code: 'CCU' },
    to: { search: 'Dhaka', code: 'DAC' },
  },
  traveller: {
    gender: 'MALE' as const,
    dob: { day: '15', month: 'Jan', year: '1990' },
    /** B2B PASSPORT_NUMBER — required, alphanumeric; no strict regex in mypartner config */
    passportNo: 'Z9876543',
    /** B2B NATIONALITY — SEARCHABLE_SELECT (required INT mybiz) */
    nationality: 'India',
    passportCountry: 'India',
    passportExpiry: { day: '15', month: 'Jan', year: '2030' },
    /** B2B MOBILE_NUMBER — 10 digits for India(91) */
    mobile: '9876543210',
    email: 'test.automation@quest2travel.com',
  },
  /**
   * Q2T PassportDetails.js fallback — used only when prefilled value missing or fails DOB_REGEX.
   * dateOfExpiry computed at runtime (future year); see getQ2TPassportFallbackData().
   */
  passport: {
    passportNo: 'Z9876543',
    surname: 'TESTUSER',
    title: 'Mr.',
    givenName: 'AUTO',
    dob: '15/01/1990',
    country: 'INDIA',
    placeOfIssue: 'DELHI',
    dateOfIssue: '12/12/2010',
    dateOfExpiry: '' as string,
    expiryYearsAhead: 8,
    minExpiryDaysAhead: 180,
  },
  bookingContact: {
    mobile: '9876543210',
    email: 'test.automation@quest2travel.com',
  },
  reviewForm: {
    textFieldValue: 'AUTO-TEST-1234567890',
    duplicateBookingReason: 'AUTO: No duplicate stay — automation E2E test booking',
    travelReason: undefined as string | undefined,
    projectCode: undefined as string | undefined,
  },
} as const;

/**
 * Production-only INT flight overrides (ENV=production / *.quest2travel.in).
 * Safer inventory: far-out dates, cheap IndiGo, dummy traveller name.
 *
 * Dates: if createRequest Trip range visible → set +monthsAhead there first;
 * Add Services departure calendar then opens inside that range (Next Month → gridcell).
 * If no trip range → Next Month only on flight widget calendar.
 */
/** Official MyBiz INT **round-trip** — return = departure + tripNights (UAT + prod). */
export const FUNNEL_INT_RT_SANITY = {
  tripNights: 2,
} as const;

export const FUNNEL_INT_PROD = {
  /** Trip + flight departure at least this many months from today */
  monthsAhead: 6,
  listing: {
    airlineNamePattern: /IndiGo|Indigo|\b6E\b/i,
    maxPriceInr: 15_000,
  },
  traveller: {
    firstName: 'Test',
    lastName: 'Test',
    /** Prefer selecting saved pax whose label contains this */
    paxLabelPattern: /Test\s+Test/i,
  },
} as const;

/**
 * B2B traveller-form validation (from fieldConfigs) — values above must satisfy these.
 */
export const B2B_TRAVELLER_VALIDATION = {
  GENDER: { required: true, allowed: ['MALE', 'FEMALE'] },
  DOB: {
    required: true,
    /** RHFDropdownDatePicker emits YYYY-MM-DD */
    isoPattern: '^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])$',
  },
  PASSPORT_NUMBER: { required: true },
  PASSPORT_ISSUING_COUNTRY: { required: true },
  PASSPORT_DATE_OF_EXPIRY: {
    required: true,
    isoPattern: '^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])$',
  },
  MOBILE_NUMBER: { required: true, pattern: '^[0-9]{10}$' },
  EMAIL: { required: true, pattern: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$' },
  LAST_NAME: { pattern: '^[a-zA-Z ]*$' },
} as const;

/** Q2T passport — PassportDetails.validateForm + requisition.constants DOB_REGEX + date.utils */
export const Q2T_PASSPORT_VALIDATION = {
  /** requisition.constants.js */
  dobRegex: '^(0[1-9]|[12]\\d|3[01])/(0[1-9]|1[0-2])/\\d{4}$',
  /** date.utils.js isDateFormatValid — calendar-valid day/month/year */
  calendarValid: true,
  dob: { required: true, format: 'DD/MM/YYYY', ui: 'InputBox #dob' },
  dateOfIssue: { required: true, format: 'DD/MM/YYYY', mustBePastOrToday: true },
  dateOfExpiry: { required: true, format: 'DD/MM/YYYY', mustBeFuture: true, minDaysAhead: 180 },
  passportNo: { required: true, allowAlphabetsOnly: true, ui: 'InputBox #passport' },
  country: { required: true, ui: 'SearchableSelect.passportSelect react-select' },
  placeOfIssue: { required: true, allowAlphabetsAndSpaceOnly: true },
  required: [
    'passportNo',
    'title',
    'givenName',
    'dob',
    'country',
    'placeOfIssue',
    'dateOfIssue',
    'dateOfExpiry',
  ] as const,
  ui: 'Corp-Q2T-UI PassportDetails.js',
  saveApi: 'POST /requisition/savePassportDetails',
} as const;

/** Q2T createRequest — driven by travelInfo.isTripWithRange + fieldsEditInfo.dateRange */
export const Q2T_CREATE_REQUEST_RULES = {
  tripDateRange: {
    when: 'travelInfo.isTripWithRange === true',
    ui: 'Corp-Q2T-UI DateSelect.js — .dateSelectWrap .dateField + DayPicker + button.dateDoneBtn',
    fields: ['Trip Start Date', 'Trip End Date'],
    validationError: 'Please select the trip start and end date',
  },
  bookingFor: {
    source: 'travelInfo.requisitionFor[]',
    skipPlaceholder: '--- Select ---',
    preferSelf: 'option with (self) or key=M',
    ui: 'Corp-Q2T-UI SelectBox ul#bookingFor li',
  },
  travelType: { source: 'travelInfo.travelGeography' },
} as const;

/** Domestic hotel funnel — dynamic future dates (never hardcode calendar days) */
export const FUNNEL_DOM_HOTEL_SANITY = {
  /**
   * CreateRequest trip range (when DateSelect visible): always ~2 calendar months from today.
   * Hotel stay dates are INDEPENDENT — always +2 months even if createRequest has no trip range.
   */
  createRequest: {
    /** Always start trip this many calendar months from today (when date fields exist) */
    tripStartMonthsAhead: 2,
    /** Trip end = start + this many days (must be > hotelStay.minNights) */
    tripWindowDays: 7,
  },
  /**
   * Hotel widget check-in/out — always from today + monthsAhead.
   * Do NOT use "first enabled cell" (that is this month when no trip DateSelect).
   */
  hotelStay: {
    monthsAhead: 2,
    minNights: 1,
  },
  city: {
    search: 'delhi',
    optionText: 'Delhi, Delhi',
    code: 'CTDEL',
    country: 'IN',
  },
  /** Codegen: SET TIME accepts default scroll values — click SET TIME is enough */
  checkInTime: 'default',
  checkOutTime: 'default',
  traveller: {
    gender: 'MALE' as const,
    dob: { day: '15', month: 'Jan', year: '1990' },
    mobile: '9876543210',
    email: 'test.automation@quest2travel.com',
  },
  bookingContact: {
    mobile: '9876543210',
    email: 'test.automation@quest2travel.com',
  },
  reviewForm: {
    textFieldValue: 'AUTO-HOTEL-TEST-1234567890',
    /** Dynamic field when org detects overlapping/duplicate hotel booking */
    duplicateBookingReason: 'AUTO: No duplicate stay — automation E2E test booking',
    travelReason: undefined as string | undefined,
    projectCode: undefined as string | undefined,
  },
} as const;

/** DOM hotel search — MyBiz funnel listing redirect */
export const FUNNEL_DOM_HOTEL_REDIRECT_RULES = {
  myBizListing: {
    urlPattern: '/funnel/hotels/listing',
    api: 'save rdbSection.accommodation from SaveWidgetDataProcessor.prepareAccommodationRedirectionURL',
  },
  listingRedirect: {
    waitMs: T.page,
    maxSearchAttempts: 2,
    retryCta: 'Select Hotel (HotelSection.js PendingSection when Hotel Selection Pending)',
    playwrightRetries: 0,
    /**
     * If Search stays on /createRequest with "Hotel in {city}" + Proceed (no listing URL) →
     * NON_AVAILABILITY_FLOW: annotate report, skip funnel steps, proceed for review.
     */
    nonAvailability: {
      url: '/createRequest',
      uiMarker: 'Hotel in {city}',
      reportAnnotation: 'NON_AVAILABILITY_FLOW',
    },
  },
  widget: {
    requiresCheckInOutTime: true,
    /** Codegen: open +ADD CHECK-IN/OUT TIME → click SET TIME (defaults OK) */
    timePickerUi: 'SET TIME (.tpSetBtn) — defaults acceptable',
    calendarRule:
      'Hotel stay ALWAYS today+monthsAhead (default 2) via DayPicker nav — independent of createRequest trip DateSelect',
    cityInput: "getByRole('textbox', { name: 'Enter City' })",
    cityOption: 'Delhi, Delhi',
    redirectLoader: 'Redirecting you to Accommodation selection page',
  },
  detailsFlow: {
    /** Codegen capture: BOOK NOW on details → review (also Select on some hotels) */
    roomCta: 'Book Now | Select',
    navigatesDirectlyToReview: true,
    /** Capture: goSTOPS dorm worked (review-component 200). Do NOT skip hostel/dorm. */
    skipHostelCards: false,
    preferNameIncludes: ['goSTOPS'] as const,
    maxHotelAttempts: 5,
    /**
     * Normal inventory gap — not a funnel page-break. User picks another card from listing.
     * MCP capture: "The property is sold out." + CHOOSE ANOTHER HOTEL (Q2T shell, not GO BACK).
     */
    soldOut: {
      messagePattern: /The property is sold out/i,
      chooseAnotherCtaPattern: /^CHOOSE ANOTHER HOTEL$/i,
    },
  },
  review: {
    /** Q2T selectNeeded → ADD TO ITINERARY (B2B EReviewPageBookButton); COMPLETE BOOKING = direct book */
    cta: 'ADD TO ITINERARY',
    ctaFallback: ['COMPLETE BOOKING', 'SEND REQUEST'] as const,
    api: '/api/v1/review-component',
    addToItineraryApi: '/api/v1/add-to-itinerary',
    /** Max shimmer/load wait per hotel then fail/retry — 1:30 */
    maxLoadMs: T.slow,
    /** Confirmed CB HTTP ≥400 — fail that hotel fast (retry next); do not burn full 90s */
    cbHttpFailFastMs: T.probeLong,
    /** @deprecated use maxLoadMs */
    failFastMs: T.slow,
    apiResponseMs: T.slow,
  },
} as const;

/**
 * Content assertions for the B2B hotel listing / details / reviews / review-page screens.
 *
 * Every string here was hardcoded inside the legacy flat `tests/*.spec.ts` suite
 * (searchPageTest, hotelDetailPage, hotelDetailPageReviewSection, hotelReviewPage,
 * addToIternary, personal). Patterns are deliberately date- and inventory-agnostic:
 * UAT hotel content changes daily, so nothing may pin a month, year or hotel name.
 */
export const FUNNEL_HOTEL_CONTENT_SUITE = {
  /** Room cards on details — B2B room-list section */
  room: {
    typeWords: ['Deluxe', 'Super Deluxe', 'Family', 'Quad'] as const,
    typePattern: /Deluxe|Super Deluxe|Family|Quad/i,
    /** Rupee glyph or per-night/per-room copy — any one proves a price rendered */
    pricePattern: /₹|per night|Per room/i,
    ctaPattern: /Select|Book Now/i,
    selectCtaPattern: /^Select$/i,
    bookNowCtaPattern: /^Book Now$/i,
  },
  /** Hotel information block on details */
  hotelInfo: {
    namePattern: /Hotel/i,
    /** Marketing copy — tolerant, description is optional in the legacy test */
    descriptionPattern: /Set in|features|offers/i,
    checkInOutPattern: /Check-in|Check-out/i,
    imageAltWords: ['property-image', 'hotel image'] as const,
  },
  /** Property Rules section on details */
  propertyRules: {
    headingPattern: /Property Rules/i,
    checkInOutPattern: /Check In|Check Out/i,
    guestProfilePattern: /Guest Profile|Unmarried couples|Primary guest/i,
  },
  /** Section tabs on details (span.lg:mr-14) */
  sections: {
    /** Legacy test clicked at most this many tabs to keep runtime sane */
    maxTabsToClick: 4,
    reviewsTabPattern: /Rating & Reviews|Reviews/i,
  },
  /** Ratings + reviews, both on the details section and the review/booking page */
  reviews: {
    ratingWords: ['Excellent', 'Very Good', 'Good', 'Average', 'Poor'] as const,
    ratingWordPattern: /Excellent|Very Good|Good|Average|Poor/i,
    /** Review page also renders "Fair" */
    ratingWordPatternWithFair: /Very Good|Excellent|Good|Average|Poor|Fair/i,
    /** Any "3.9"-style score */
    scorePattern: /[0-9]\.[0-9]/,
    /** Review page renders the aggregate alone in its own node */
    exactScorePattern: /^[0-9]\.[0-9]$|^[0-9]$/,
    countLabelPattern: /ratings|reviews/i,
    reviewOrRatingPattern: /review|rating/i,
    percentagePattern: /[0-9]+%/,
    userReviewsHeadingPattern: /User Reviews/i,
    sectionHeadingPattern: /User Ratings|Reviews|Rating/i,
    /** Words that appear in free-text review bodies */
    bodyKeywordPattern: /Stay|hotel|room|service/i,
    contentKeywordPattern: /location|service|room|hotel|breakfast/i,
    /** Review card headlines */
    titlePattern: /Excellent Stay|Very Good|Terrible Stay|Poor/i,
    /** Any review-ish node — bodies plus sentiment headlines */
    anyReviewPattern: /Stay|hotel|room|service|Excellent|Terrible/i,
    readAllPattern: /Read all Reviews|Read All|View All Reviews/i,
    /**
     * Date-agnostic replacement for the stale `November|December|2025|2024`.
     * Matches "12 Nov 2025", "Nov'25", "12/11/2025" and bare 19xx/20xx years.
     */
    datePattern:
      /(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s*'?\s*\d{2,4}|\d{1,2}\/\d{1,2}\/\d{2,4}|\b(19|20)\d{2}\b/i,
    /** Rating distribution visuals — class-name based, B2B markup has no testids here */
    distributionClassWords: ['rating', 'distribution', 'breakdown'] as const,
    progressClassWords: ['bar', 'progress'] as const,
    starClassWords: ['star', 'rating'] as const,
    /** Rating bucket labels ("5 4 3 2 1" plus the word form) */
    categoryLabelPattern: /5|4|3|2|1|Excellent|Very Good|Good|Average|Poor/i,
  },
  /** Listing filter rail — labels are org/inventory dependent, so all are optional */
  listing: {
    selectFiltersHeading: 'Select Filters',
    filterLabels: ['GST Assured', 'Breakfast Included', 'Very Good: 3.5+'] as const,
    /** Legacy result probe: any div whose text starts with "Hotel" */
    resultCardPattern: /^Hotel/,
    scroll: {
      maxAttempts: 5,
      /** Stop early once a scroll adds no new cards */
      stopWhenCountUnchanged: true,
    },
  },
  /** Review/booking page → ADD TO ITINERARY → back to Q2T */
  addToItinerary: {
    /** Legacy test typed "test" into the single unlabelled remarks box */
    remarks: 'test',
    ctaPattern: /^ADD TO ITINERARY$/i,
    proceedForReviewPattern: /Proceed for review/i,
    proceedTimeoutMs: T.element,
  },
  /** MMT-hosted Personal Travel hotel booking (not the B2B corporate funnel) */
  personalTravel: {
    entryLinkText: 'PERSONAL TRAVEL', // matched case-insensitively via /personal\\s+travel/i
    hotelsTabText: 'Hotels',
    citySearch: 'Delhi',
    /** Concatenated autosuggest row text: "Delhi" + "City in India" + "City" */
    cityOptionText: 'DelhiCity in IndiaCity',
    cityOptionExact: false,
    cityPlaceholderPattern: /^City, Property Name or Location$/,
    stay: {
      checkInDaysAhead: 4,
      checkOutDaysAfterCheckIn: 5,
    },
    guests: { extraAdultClicks: 0 },
    /** .cirLoaderWpr — MMT circular loader between SEARCH and the listing */
    loaderVisibleTimeoutMs: T.probeLong,
    loaderDetachedTimeoutMs: T.element,
  },
  /**
   * Hotel Int Personal — MMT Personal Travel hotels, international city (codegen Dubai).
   * Terminal: COMPLETE BOOKING → payment peek ~2s → close (do not pay).
   */
  personalTravelInt: {
    entryLinkText: 'PERSONAL TRAVEL',
    hotelsTabText: 'Hotels',
    citySearch: 'dubai',
    /** Autosuggest exact row label from codegen */
    cityOptionText: 'Dubai',
    cityOptionExact: true,
    cityPlaceholderPattern: /^City, Property Name or Location$/,
    stay: {
      /** ~1 month out (codegen used Next Month); nights = 2 */
      checkInDaysAhead: 28,
      checkOutDaysAfterCheckIn: 2,
    },
    guests: { extraAdultClicks: 1 },
    /** Prefer this property when present; else first usable card */
    preferredHotelPattern: /Citymax Hotel Bur Dubai/i,
    loaderVisibleTimeoutMs: T.probeLong,
    loaderDetachedTimeoutMs: T.element,
  },
  /** Legacy B2B stay window when the widget is driven day-offset style */
  stay: {
    checkInDaysAhead: 2,
    checkOutDaysAfterCheckIn: 3,
  },
  timeouts: {
    contentVisibleMs: T.element,
    optionalContentMs: T.probeLong,
    detailsReadyMs: T.slow,
  },
} as const;

/**
 * Personal Travel INT flight (MMT-hosted, bookingType=PERSONAL).
 * Aligns with official prod INT inventory rules on every env:
 * departure ≥ +monthsAhead, IndiGo/6E under maxPriceInr.
 * Terminal = PROCEED TO PAY → payment peek ~2s → close (do not pay).
 */
export const FUNNEL_PERSONAL_INT_FLIGHT = {
  monthsAhead: FUNNEL_INT_PROD.monthsAhead,
  listing: FUNNEL_INT_PROD.listing,
  route: FUNNEL_INT_SANITY.route,
  traveller: {
    ...FUNNEL_INT_SANITY.traveller,
    firstName: FUNNEL_INT_PROD.traveller.firstName,
    lastName: FUNNEL_INT_PROD.traveller.lastName,
  },
  bookingContact: FUNNEL_INT_SANITY.bookingContact,
  listingUrlMustInclude: 'bookingType=PERSONAL',
} as const;

/**
 * Official DOMESTIC one-way flight — Q2T lob `/flight/search` (NOT MyBiz `/funnel/flights`).
 * Same lob surface as Personal DOM; entry = Work Travel requisition + FlightWidget.
 * Route: CCU→BLR OW. Dates: DayPicker +monthsAhead (prod) / +flightDaysAhead (UAT).
 * Listing: VIEW FARES → SELECT → CONTINUE → PROCEED WITHOUT SELECTION →
 * ADD TO ITINERARY → Continue Anyway → Proceed for review.
 * Terminal: Proceed for review only — never Submit (all envs); prod network guard too.
 */
export const FUNNEL_DOM_FLIGHT = {
  monthsAhead: FUNNEL_INT_PROD.monthsAhead,
  /** Non-prod sanity when not forcing +monthsAhead */
  flightDaysAhead: FUNNEL_INT_SANITY.flightDaysAhead,
  createRequest: FUNNEL_INT_SANITY.createRequest,
  listing: FUNNEL_INT_PROD.listing,
  route: {
    from: { search: 'Kolkata', code: 'CCU' },
    to: { search: 'Bengaluru', code: 'BLR' },
  },
  traveller: {
    ...FUNNEL_INT_SANITY.traveller,
    firstName: FUNNEL_INT_PROD.traveller.firstName,
    lastName: FUNNEL_INT_PROD.traveller.lastName,
  },
  /** Official DOM air revamp → lob …/flight/search?requisitionId=… */
  listingUrlMustMatch: /\/flight\/search/i,
} as const;

/**
 * Personal Travel DOMESTIC round-trip flight (codegen: CCU→BLR, 1 adult — no multipax).
 * Dates: depart today+monthsAhead, return +tripNights (same DayPicker pattern as INT).
 * Listing: VIEW FARES → SELECT → NEXT FLIGHT → SELECT → CONTINUE (prefer IndiGo/6E).
 * Traveller: single saved pax **TEST TEST**.
 * Terminal: COMPLETE BOOKING → payment peek ~2s → close (do not pay).
 */
export const FUNNEL_PERSONAL_DOM_FLIGHT = {
  monthsAhead: FUNNEL_INT_PROD.monthsAhead,
  tripNights: 2,
  adults: 1,
  listing: FUNNEL_INT_PROD.listing,
  route: {
    from: { search: 'Kolkata', code: 'CCU' },
    to: { search: 'Bengaluru', code: 'BLR' },
  },
  traveller: {
    ...FUNNEL_INT_SANITY.traveller,
    firstName: FUNNEL_INT_PROD.traveller.firstName,
    lastName: FUNNEL_INT_PROD.traveller.lastName,
  },
  /** Single saved pax (codegen: button "TEST TEST") */
  travellerButtonName: 'TEST TEST',
  travellerLabelPattern: /Test\s+Test/i,
  bookingContact: FUNNEL_INT_SANITY.bookingContact,
  /**
   * Personal DOM often redirects to lob `/flight/search` (not funnel listing).
   * INT personal still uses funnel `bookingType=PERSONAL`.
   */
  listingUrlMustMatch: /\/flight\/search|bookingType=PERSONAL|\/funnel\/flights\/listing/i,
} as const;

/** INT flight search — MyBiz funnel vs legacy organic availability */
export const FUNNEL_INT_REDIRECT_RULES = {
  myBizListing: {
    urlPattern: '/funnel/flights/listing',
    api: 'save rdbSection.mmtAirRedirect / redirectFormData.flowType=LISTING',
  },
  organicIntl: {
    urlPattern: '/frontend/airlineservices/intWithAvailabilty/',
    ui: 'Flight Availability + international travel desk Ok modal',
    expectedOutcome: 'Test fails with ORGANIC_INTL_FUNNEL + screenshot attachment',
    reason: 'Org does not have MyBiz INT funnel enabled',
  },
  listingRedirect: {
    /** Per search attempt — not 120s; retry via Select Flight before fail */
    waitMs: T.page,
    maxSearchAttempts: 2,
    retryCta: 'Select Flight (AirSection.js PendingSection when Flight Selection Pending)',
    playwrightRetries: 0,
  },
} as const;
