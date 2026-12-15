/**
 * Funnel source-of-truth map.
 *
 * UI change workflow (no auto-heal):
 * 1. Test fails → playwright trace
 * 2. Find key in FUNNEL_LOCATOR_META → open UI source file
 * 3. Update selector in funnel-locators.ts only
 * 4. Re-run mybiz-int-funnel.sanity.spec.ts
 *
 * Static test data: funnel-test-data.ts | API waits: api-waits.ts + constants.ts
 */

export const FUNNEL_UI_SOURCES = {
  q2t: {
    createRequest: 'Corp-Q2T-UI/src/client/desktop/containers/CreateRequest/CreateRequest.js',
    addServices: 'Corp-Q2T-UI/src/client/desktop/containers/AddServices/AddServices.js',
    sendForApproval: 'Corp-Q2T-UI/src/client/desktop/containers/SendForApproval/',
    flightWidget: 'Corp-Q2T-UI/src/client/desktop/components/FlightWidget/FlightWidget.js',
    selectBox: 'Corp-Q2T-UI SelectBox component (data-testid="selectBox")',
    nestedForm: 'Corp-Q2T-UI NestedFormWrapper (data-testid="textInput")',
  },
  b2b: {
    listing: 'B2B-Flights-CBackend listing funnel',
    review: 'B2B-Flights-CBackend review-stream',
    travellerForm: 'B2B-Shopfront/funnel-ui/TravelerForm/PaxForm/PaxItem.jsx',
    travellerFormFill: 'q2t-automation/src/utils/funnel-traveller-form-fill.ts',
    seatMap: 'B2B-Flights-CBackend seat.constants.ts',
    footer: 'B2B-Flights-CBackend mybiz/footer.service.ts',
    continueAnywayModal: 'B2B-Flights-CBackend reviewAddonPopup.service.ts',
    hotelListing: 'B2B-Hotels-CBackend listing sections (div.cardLayout card + filter rail)',
    hotelDetails:
      'B2B-Shopfront hotel-funnel-ui details (hotel info, image gallery, room list, Property Rules, span.lg:mr-14 section tabs)',
    hotelReviewsSection:
      'B2B-Shopfront hotel-funnel-ui details → Rating & Reviews (User Ratings, distribution bars, User Reviews cards)',
    hotelReviewPage: 'B2B-Hotels-CBackend fare-details-section.service.ts (review/booking page)',
  },
  /** MMT-hosted Personal Travel — outside the corporate B2B funnel */
  mmt: {
    personalTravelHotel:
      'MMT hotels widget via Q2T Personal Travel (data-testid="textInput" city, .cirLoaderWpr loader, Request to Book / Book Now)',
  },
  backend: {
    saveRedirect: 'Corp-Q2T-CBackend SaveWidgetDataProcessor + FunnelRedirectionController',
    requisitionApis:
      'Corp-Q2T-CBackend requisition (/travelInfo, /addServices, /reviewForm, /submit)',
  },
} as const;

export const LOCATOR_PRIORITY = ['api', 'testid', 'role', 'css'] as const;

/** Maps funnel-locators.ts keys → UI source. Update when component moves/renames. */
export const FUNNEL_LOCATOR_META = {
  q2t: {
    pageTitle: { source: FUNNEL_UI_SOURCES.q2t.createRequest, strategy: 'css' },
    internationalTab: { source: FUNNEL_UI_SOURCES.q2t.createRequest, strategy: 'css' },
    bookingForDropdown: { source: FUNNEL_UI_SOURCES.q2t.createRequest, strategy: 'css' },
    createItineraryButton: { source: FUNNEL_UI_SOURCES.q2t.createRequest, strategy: 'css' },
    dateSelectWrap: {
      source: 'Corp-Q2T-UI/.../DateSelect/DateSelect.js (.dateSelectWrap)',
      strategy: 'css',
    },
    addServicesSection: { source: FUNNEL_UI_SOURCES.q2t.addServices, strategy: 'css' },
    addServicesHeading: { source: FUNNEL_UI_SOURCES.q2t.addServices, strategy: 'css' },
    proceedForReview: { source: FUNNEL_UI_SOURCES.q2t.createRequest, strategy: 'role' },
    reviewSelectBox: { source: FUNNEL_UI_SOURCES.q2t.selectBox, strategy: 'testid' },
    reviewTextInput: { source: FUNNEL_UI_SOURCES.q2t.nestedForm, strategy: 'testid' },
    submitRequest: { source: FUNNEL_UI_SOURCES.q2t.sendForApproval, strategy: 'role' },
    funnelFlightSection: { source: FUNNEL_UI_SOURCES.q2t.addServices, strategy: 'css' },
  },
  b2b: {
    listingProceed: { source: FUNNEL_UI_SOURCES.b2b.listing, strategy: 'role' },
    listingModifySearch: { source: FUNNEL_UI_SOURCES.b2b.listing, strategy: 'role' },
    listingBookingForLabel: { source: FUNNEL_UI_SOURCES.b2b.listing, strategy: 'text' },
    listingPassengersClassLabel: { source: FUNNEL_UI_SOURCES.b2b.listing, strategy: 'text' },
    reviewContinue: { source: FUNNEL_UI_SOURCES.b2b.review, strategy: 'role' },
    reviewConfirm: { source: FUNNEL_UI_SOURCES.b2b.review, strategy: 'role' },
    addToItinerary: { source: FUNNEL_UI_SOURCES.b2b.review, strategy: 'role' },
    skipToAckLink: { source: FUNNEL_UI_SOURCES.b2b.footer, strategy: 'role' },
    seatFooterContinue: { source: FUNNEL_UI_SOURCES.b2b.footer, strategy: 'css' },
    continueAnyway: { source: FUNNEL_UI_SOURCES.b2b.continueAnywayModal, strategy: 'role' },
    seatsAndMealsHeading: { source: FUNNEL_UI_SOURCES.b2b.review, strategy: 'text' },
    seatMapRoot: { source: FUNNEL_UI_SOURCES.b2b.seatMap, strategy: 'css' },
    travellerPaxSelectorLabel: {
      source: 'B2B-Shopfront/funnel-ui/.../PaxForm/PaxItem.jsx (RHFCheckBox label.pax-selector-checkbox)',
      strategy: 'css',
    },
    travellerOptionsList: {
      source: 'B2B-Shopfront/funnel-ui/.../PaxForm/PaxGroup.jsx ul.optnsCtr',
      strategy: 'css',
    },
  },
  widget: {
    widgetWrap: { source: FUNNEL_UI_SOURCES.q2t.flightWidget, strategy: 'css' },
    searchFlights: { source: FUNNEL_UI_SOURCES.q2t.flightWidget, strategy: 'css' },
    oneWayTab: { source: FUNNEL_UI_SOURCES.q2t.flightWidget, strategy: 'css' },
    autocompleteInput: { source: FUNNEL_UI_SOURCES.q2t.flightWidget, strategy: 'css' },
  },
  dashboard: {
    startTripCard: { source: 'Corp-Q2T-UI/.../Landing/Landing.js', strategy: 'css' },
    welcomeTourClose: { source: 'Landing.js productTour bottomSheet (.closeCross)', strategy: 'css' },
    bottomSheetBackdrop: { source: 'Landing.js productTour — blocks Work Travel if not dismissed', strategy: 'css' },
  },
  /** createB2BHotelFunnelLocators — details screen content keys */
  b2bHotelDetails: {
    propertySoldOutMessage: {
      source: 'B2B-Shopfront / Q2T hotel funnel — sold-out inventory (not page-break)',
      strategy: 'text',
    },
    chooseAnotherHotelButton: {
      source: 'B2B-Shopfront / Q2T hotel funnel — returns to listing',
      strategy: 'role',
    },
    okayButton: { source: FUNNEL_UI_SOURCES.q2t.addServices, strategy: 'role' },
    searchLoadingModal: {
      source: 'Corp-Q2T-UI .loadingSectionModal — funnel redirect overlay',
      strategy: 'css',
    },
    detailsHotelName: { source: FUNNEL_UI_SOURCES.b2b.hotelDetails, strategy: 'text' },
    detailsHotelImages: { source: FUNNEL_UI_SOURCES.b2b.hotelDetails, strategy: 'css' },
    detailsHotelDescription: { source: FUNNEL_UI_SOURCES.b2b.hotelDetails, strategy: 'text' },
    detailsCheckInOutLabels: { source: FUNNEL_UI_SOURCES.b2b.hotelDetails, strategy: 'text' },
    detailsRoomTypes: { source: FUNNEL_UI_SOURCES.b2b.hotelDetails, strategy: 'text' },
    detailsRoomPrices: { source: FUNNEL_UI_SOURCES.b2b.hotelDetails, strategy: 'text' },
    detailsRoomCtaButtons: { source: FUNNEL_UI_SOURCES.b2b.hotelDetails, strategy: 'role' },
    detailsSelectRoomButtons: { source: FUNNEL_UI_SOURCES.b2b.hotelDetails, strategy: 'role' },
    detailsBookNowButtons: { source: FUNNEL_UI_SOURCES.b2b.hotelDetails, strategy: 'role' },
    detailsPropertyRulesHeading: { source: FUNNEL_UI_SOURCES.b2b.hotelDetails, strategy: 'text' },
    detailsPropertyRulesCheckInOut: { source: FUNNEL_UI_SOURCES.b2b.hotelDetails, strategy: 'text' },
    detailsGuestProfileRules: { source: FUNNEL_UI_SOURCES.b2b.hotelDetails, strategy: 'text' },
    detailsSectionTabs: {
      source: `${FUNNEL_UI_SOURCES.b2b.hotelDetails} — Tailwind span.lg:mr-14, breaks if utility classes change`,
      strategy: 'css',
    },
    detailsMainContent: { source: FUNNEL_UI_SOURCES.b2b.hotelDetails, strategy: 'css' },
    detailsReviewsTab: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewsSection, strategy: 'text' },
  },
  /** createB2BHotelFunnelLocators — Rating & Reviews section on details */
  b2bHotelReviews: {
    reviewsOverallRatingWord: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewsSection, strategy: 'text' },
    reviewsRatingScores: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewsSection, strategy: 'text' },
    reviewsRatingCountLabels: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewsSection, strategy: 'text' },
    reviewsRatingCategories: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewsSection, strategy: 'text' },
    reviewsRatingPercentages: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewsSection, strategy: 'text' },
    reviewsUserReviewsHeading: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewsSection, strategy: 'text' },
    reviewsSectionHeading: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewsSection, strategy: 'text' },
    reviewsBodyTexts: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewsSection, strategy: 'text' },
    reviewsContentKeywords: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewsSection, strategy: 'text' },
    reviewsTitles: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewsSection, strategy: 'text' },
    reviewsAnyReviewNodes: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewsSection, strategy: 'text' },
    reviewsReviewerDates: {
      source: `${FUNNEL_UI_SOURCES.b2b.hotelReviewsSection} — pattern must stay date-agnostic`,
      strategy: 'text',
    },
    reviewsReadAllLink: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewsSection, strategy: 'text' },
    reviewsReadAllLinks: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewsSection, strategy: 'text' },
  },
  /** createB2BHotelFunnelLocators — review/booking page rating widgets + remarks */
  b2bHotelReviewPage: {
    reviewPageExactRatingScore: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewPage, strategy: 'text' },
    reviewPageRatingWords: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewPage, strategy: 'text' },
    reviewPageStarElements: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewPage, strategy: 'css' },
    reviewPageReviewOrRatingText: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewPage, strategy: 'text' },
    reviewPageRatingContainers: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewPage, strategy: 'css' },
    reviewPagePercentages: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewPage, strategy: 'text' },
    reviewPageProgressBars: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewPage, strategy: 'css' },
    reviewPageCategoryLabels: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewPage, strategy: 'text' },
    reviewPageRemarksInput: {
      source: `${FUNNEL_UI_SOURCES.b2b.hotelReviewPage} — empty <label>, so getByLabel('') is the only handle`,
      strategy: 'role',
    },
    reviewPageTextboxes: { source: FUNNEL_UI_SOURCES.b2b.hotelReviewPage, strategy: 'role' },
    reviewPageProceedForReview: { source: FUNNEL_UI_SOURCES.q2t.createRequest, strategy: 'role' },
  },
  /** createHotelListingFilterLocators */
  hotelListingFilter: {
    selectFiltersHeading: { source: FUNNEL_UI_SOURCES.b2b.hotelListing, strategy: 'text' },
    filterByLabel: {
      source: `${FUNNEL_UI_SOURCES.b2b.hotelListing} — filter rows are <span>, labels are org/inventory dependent`,
      strategy: 'text',
    },
    hotelResultCards: { source: FUNNEL_UI_SOURCES.b2b.hotelListing, strategy: 'text' },
    hotelCards: { source: `${FUNNEL_UI_SOURCES.b2b.hotelListing} — div.cardLayout`, strategy: 'css' },
    hotelCardTitle: {
      source: 'B2B-Hotels-CBackend hotel-highlight.task — font-bold text-xl (not View Distance link)',
      strategy: 'css',
    },
    excludeOutOfPolicyLabel: {
      source: 'B2B-Hotels-CBackend convert-filters createOutOfPolicyFilterGroup — Exclude Out of Policy Hotels',
      strategy: 'text',
    },
    excludeOutOfPolicyCheckbox: {
      source: 'B2B-Shopfront ToggleSwitch input[type=checkbox] near EX_OOP_HOTELS label',
      strategy: 'css',
    },
    noHotelsAvailable: {
      source: 'B2B-Hotels-CBackend no-more-hotels.task — No Hotels Available',
      strategy: 'text',
    },
    okayButton: { source: FUNNEL_UI_SOURCES.q2t.addServices, strategy: 'role' },
    listingPageCannotBeLoaded: { source: FUNNEL_UI_SOURCES.b2b.hotelListing, strategy: 'text' },
  },
  /** createPersonalTravelHotelLocators */
  personalTravelHotel: {
    personalTravelEntry: { source: 'Corp-Q2T-UI/.../Landing/Landing.js', strategy: 'text' },
    hotelsTab: { source: FUNNEL_UI_SOURCES.mmt.personalTravelHotel, strategy: 'text' },
    startBookingButton: { source: FUNNEL_UI_SOURCES.mmt.personalTravelHotel, strategy: 'role' },
    cityField: { source: FUNNEL_UI_SOURCES.mmt.personalTravelHotel, strategy: 'text' },
    cityInput: { source: FUNNEL_UI_SOURCES.mmt.personalTravelHotel, strategy: 'testid' },
    cityOptionByText: { source: FUNNEL_UI_SOURCES.mmt.personalTravelHotel, strategy: 'text' },
    searchButton: { source: FUNNEL_UI_SOURCES.mmt.personalTravelHotel, strategy: 'role' },
    searchLoader: {
      source: `${FUNNEL_UI_SOURCES.mmt.personalTravelHotel} — .cirLoaderWpr`,
      strategy: 'css',
    },
    hotelCards: { source: FUNNEL_UI_SOURCES.mmt.personalTravelHotel, strategy: 'css' },
    requestToBookButton: { source: FUNNEL_UI_SOURCES.mmt.personalTravelHotel, strategy: 'role' },
    bookNowButton: { source: FUNNEL_UI_SOURCES.mmt.personalTravelHotel, strategy: 'role' },
    okayButton: { source: FUNNEL_UI_SOURCES.mmt.personalTravelHotel, strategy: 'role' },
    completeBookingButton: { source: FUNNEL_UI_SOURCES.mmt.personalTravelHotel, strategy: 'role' },
    cancelButton: { source: FUNNEL_UI_SOURCES.mmt.personalTravelHotel, strategy: 'role' },
    confirmRoomHeading: { source: FUNNEL_UI_SOURCES.mmt.personalTravelHotel, strategy: 'text' },
    nonRefundableRateText: { source: FUNNEL_UI_SOURCES.mmt.personalTravelHotel, strategy: 'text' },
    continueBookingButton: { source: FUNNEL_UI_SOURCES.mmt.personalTravelHotel, strategy: 'role' },
    calendarDayByLabel: {
      source: `${FUNNEL_UI_SOURCES.mmt.personalTravelHotel} — gridcell "Tue Dec 16 2025"`,
      strategy: 'role',
    },
    calendarDayCells: { source: FUNNEL_UI_SOURCES.mmt.personalTravelHotel, strategy: 'role' },
    enabledCalendarDays: { source: FUNNEL_UI_SOURCES.mmt.personalTravelHotel, strategy: 'css' },
    confirmDateSelection: {
      source: `${FUNNEL_UI_SOURCES.mmt.personalTravelHotel} — displays "Done", labelled "Confirm date selection"`,
      strategy: 'role',
    },
    calendarDone: { source: FUNNEL_UI_SOURCES.mmt.personalTravelHotel, strategy: 'role' },
  },
} as const;
