/**
 * Central funnel locators — single edit point on UI change.
 * Metadata (UI source file per key): funnel-source-map.ts → FUNNEL_LOCATOR_META
 * Priority: testid → role+name → CSS. Page objects import factories only — no inline selectors.
 */

import { Locator, Page } from '@playwright/test';
import { FUNNEL_DOM_HOTEL_REDIRECT_RULES, FUNNEL_HOTEL_CONTENT_SUITE } from './funnel-test-data';

const HOTEL_CONTENT = FUNNEL_HOTEL_CONTENT_SUITE;

/** `[class*="a"], [class*="b"]` — B2B rating/progress markup exposes no testids or roles */
function classContainsSelector(words: readonly string[]): string {
  return words.map((word) => `[class*="${word}"]`).join(', ');
}

/** Q2T screens after funnel return + requisition setup used by INT funnel sanity */
export function createQ2TFunnelLocators(page: Page) {
  const funnelFlightSection = page.locator('.serviceDetails').filter({
    has: page.locator('.funnelFlightIcon, .multiFltIcon'),
  });

  return {
    pageTitle: page.locator('h2:has-text("Travel Information")').first(),
    domesticTab: page.locator('ul.travelTab li:has-text("Domestic")').first(),
    internationalTab: page.locator('ul.travelTab li:has-text("International")').first(),
    bookingForDropdown: page
      .locator('div.selectWrap')
      .filter({ has: page.locator('label:has-text("Booking for")') })
      .first(),
    bookingForOptions: page.locator('ul#bookingFor li, [id="bookingFor"] li'),
    startDateInput: page.locator('.dateSelectWrap .dateField').first(),
    returnDateInput: page.locator('.dateSelectWrap .dateField').nth(1),
    dateSelectWrap: page.locator('.dateSelectWrap').first(),
    dateSelectPopup: page.locator('.dateSelectPopup').first(),
    dateDoneButton: page.locator('button.dateDoneBtn, button:has-text("Done")').first(),
    tripDateRangeError: page.locator('p.errorText.dateMsg, .dateSelectWrap ~ p.errorText').first(),
    createItineraryButton: page.locator('button:has-text("Create Itinerary")').first(),
    passportSection: page.locator('div.passportDetails').first(),
    passportHeading: page.locator('div.passportDetails h2:has-text("Passport Details")').first(),
    passportSaveProceed: page
      .locator('div.passportDetails button.createItnryBtn')
      .filter({ hasText: /SAVE AND PROCEED|VERIFY AND PROCEED/i })
      .first(),
    addServicesSection: page.locator('div.addSerWrap, section:has-text("Add Services")').first(),
    addServicesHeading: page.locator('h2:has-text("Add Services")').first(),
    serviceTiles: page.locator('div.servicesLobTile, div.allServices > div'),
    proceedForReview: page.getByRole('button', { name: /proceed for review/i }).first(),
    funnelFlightSection,
    flightRouteHint: page.getByText(/Flights|Kolkata|Dhaka|CCU|DAC/i).first(),
    flightSelectionPending: page.getByText(/flight selection pending/i).first(),
    selectFlightCta: page.locator('.linkText.ctaBold', { hasText: /^Select Flight$/i }).first(),
    hotelSelectionPending: page.getByText(/hotel selection pending/i).first(),
    selectHotelCta: page.locator('.linkText.ctaBold', { hasText: /^Select Hotel$/i }).first(),
    funnelHotelSection: page.locator('.serviceDetails').filter({
      has: page.locator('.hotelIconItnry, [class*="hotelIcon"]'),
    }),
    hotelCityHint: page.getByText(/Delhi|Accommodation|Hotel/i).first(),
    reviewSelectBox: page.getByTestId('selectBox'),
    reviewTextInput: page.getByTestId('textInput'),
    /** Accessible textboxes (textarea InputBox often lacks data-testid=textInput) */
    reviewTextboxes: page.getByRole('textbox'),
    reviewFieldRequiredError: page.getByText(/^This field is required$/i),
    reviewDuplicateBookingReason: page.getByRole('textbox', {
      name: /Reason For Duplicate Booking/i,
    }),
    reviewDropdownOption: page.locator('ul.list li:visible, ul[id] li:visible').first(),
    submitRequest: page.getByRole('button', { name: /^Submit Request$/i }).first(),
    reviewSubmitFormMarker: page.locator('button:has-text("Submit Request")'),
    incompleteServicesConfirm: page.getByRole('button', { name: /^Create Itinerary$/i }),
    declarationCheckbox: page.locator('.checkBoxWrap input[type="checkbox"]:visible'),
    requestDetailsShimmer: page.locator('.reqDetailsShimmer'),
    requestDetailsTravelCard: page.locator('.reqDetailsTravelInfoCard').first(),
    requestDetailsServerError: page.locator('.serverErrorBlock, .serverError, [class*="ServerError"]').first(),
  } as const;
}

export type Q2TFunnelLocators = ReturnType<typeof createQ2TFunnelLocators>;

/** B2B MyBiz funnel listing + review (server-driven) */
export function createB2BFunnelLocators(page: Page) {
  const seatMapRoot = page.locator('.seatSelctrWpr').first();

  return {
    listingProceed: page.getByRole('button', { name: /^PROCEED$/i }).first(),
    /** Capture: expand fare family before PROCEED (IndiGo often behind this) */
    listingViewFares: page.getByRole('button', { name: /^VIEW FARES$/i }),
    listingAllProceed: page.getByRole('button', { name: /^PROCEED$/i }),
    /** Personal DOM RT listing — fare CTA is often SELECT (not PROCEED) */
    listingSelect: page.getByRole('button', { name: /^SELECT$/i }),
    listingNextFlight: page.getByRole('button', { name: /^NEXT FLIGHT$/i }).first(),
    listingContinue: page.getByRole('button', { name: /^CONTINUE$/i }).first(),
    /**
     * Listing sticky search bar (screenshot): Modify Search enabled;
     * BOOKING FOR + PASSENGERS & CLASS display-only / disabled in MyBiz INT.
     */
    listingModifySearch: page.getByRole('button', { name: /^Modify Search$/i }).first(),
    listingBookingForField: page
      .locator('div, section, li, span')
      .filter({ hasText: /^BOOKING FOR$/i })
      .first()
      .locator('xpath=ancestor::*[self::div or self::li or self::section][1]'),
    listingBookingForLabel: page.getByText(/^BOOKING FOR$/i).first(),
    listingPassengersClassField: page
      .locator('div, section, li, span')
      .filter({ hasText: /^PASSENGERS\s*&\s*CLASS$/i })
      .first()
      .locator('xpath=ancestor::*[self::div or self::li or self::section][1]'),
    listingPassengersClassLabel: page.getByText(/^PASSENGERS\s*&\s*CLASS$/i).first(),
    /** B2B listing hard fail (Error Code) — not shimmer; fail-fast */
    listingPageCannotBeLoaded: page.getByText(/Page cannot be loaded/i).first(),
    listingGoBack: page.getByRole('button', { name: /^GO BACK$/i }).first(),
    /** MyBiz INT RT — Flight Selection View (viewTypeFilter); B2B fltSlctView rows */
    flightSelectionViewTitle: page.getByText(/Flight Selection View/i).first(),
    listingCombinedViewOption: page.locator('.fltSlctView').filter({ hasText: /Combined View/i }).first(),
    listingIndividualViewOption: page.locator('.fltSlctView').filter({ hasText: /Individual View/i }).first(),
    reviewContinue: page.getByRole('button', { name: /^CONTINUE$/i }).first(),
    reviewConfirm: page.getByRole('button', { name: /^CONFIRM$/i }).first(),
    reviewDetailsHeading: page.getByText(/^Review Details$/i).first(),
    completeBookingHeading: page.getByText(/complete your booking/i).first(),
    addToItinerary: page.getByRole('button', { name: /^ADD TO ITINERARY$/i }).first(),
    /** Personal DOM — click → payment peek ~2s → close (do not pay) */
    completeBooking: page.getByRole('button', { name: /^COMPLETE BOOKING$/i }).first(),
    /** Personal Travel INT — click → payment peek ~2s → close (do not pay) */
    proceedToPay: page.getByRole('button', { name: /^PROCEED TO PAY$/i }).first(),
    /** Lob seats footer — skip map without picking (sticky; often below fold) */
    proceedWithoutSelection: page
      .getByRole('button', { name: /PROCEED\s+WITHOUT\s+SELECTION/i })
      .first(),
    /** Lob review accordion / tabs for seats+meals+baggage */
    lobSeatsMealsSection: page
      .getByRole('button', { name: /SEATS,\s*MEALS AND BAGGAGE|^Seats$/i })
      .first(),
    sendRequest: page.getByRole('button', { name: /^SEND REQUEST$/i }).first(),
    skipToAckLink: page
      .getByRole('link', { name: /skip to acknowledgement|skip to addons/i })
      .first(),
    skipToAckText: page.getByText(/skip to acknowledgement|skip to addons/i).first(),
    seatFooterContinue: page
      .locator('button.primaryBtn.smallActnBtn, button.primaryBtn.regularActnBtn')
      .filter({ hasText: /^CONTINUE$/i })
      .last(),
    seatFooterContinueSmall: page
      .locator('button.primaryBtn.smallActnBtn')
      .filter({ hasText: /^CONTINUE$/i })
      .last(),
    /** Lob Review Addons = CONTINUE ANYWAY; B2B mybiz = Continue Anyway */
    continueAnyway: page
      .getByRole('button', { name: /continue\s*anyway/i })
      .first(),
    seatsAndMealsHeading: page.getByText(/seats and meals/i).first(),
    seatSelectionLabel: page.getByText(/\d+ of \d+ seat\(s\) selected/i).first(),
    makePrimaryLink: page
      .getByRole('link', { name: /make primary|set as primary|primary traveller/i })
      .first(),
    /** B2B PaxItem — input is display:none; click label.pax-selector-checkbox (PaxItem.jsx) */
    travellerOptionsList: page.locator('ul.optnsCtr').first(),
    travellerPaxSelectorLabel: page.locator(
      'ul.optnsCtr label.pax-selector-checkbox, ul.optnsCtr label.rhf-checkbox.pax-selector-checkbox'
    ),
    travellerPaxCheckboxInput: page.locator('ul.optnsCtr input[type="checkbox"]'),
    travellerAddedCounter: page.getByText(/\d+\s*\/\s*\d+\s+added/i).first(),
    travellerExpandedForm: page.locator('.pax-details-sub--form').first(),
    travellerCheckbox: page.locator('ul.optnsCtr input[type="checkbox"]'),
    seatMapRoot,
    availableSeatByIcon: seatMapRoot.locator(
      '.seatRow .seatWpr:has(.emptySeatIcon, .freeSeatIcon):not(.colLabel):not(.rowLabel):not(:has(.ocpdSeatIcon))'
    ),
    availableSeatCell: seatMapRoot.locator(
      '.seatRow .seatWpr.perfectCenter:not(.colLabel):not(.rowLabel):not(:has(.ocpdSeatIcon)):not(.selected)'
    ),
    seatMapCellSample: seatMapRoot.locator('.seatWpr'),
  } as const;
}

export type B2BFunnelLocators = ReturnType<typeof createB2BFunnelLocators>;

/** Q2T flight widget (Add Services → Flights) */
export function createFlightWidgetLocators(page: Page) {
  const widgetWrap = page.locator('.widgetWrap').first();

  return {
    widgetWrap,
    searchFlights: page.locator('button.addSerBtn:has-text("Search Flights")').first(),
    oneWayTab: page.locator('.widgetTabs li:has-text("ONE WAY")').first(),
    roundTripTab: page.locator('.widgetTabs li:has-text("ROUND TRIP")').first(),
    autocompleteInput: page.locator('.autoComWrap:visible input').first(),
    autocompleteOptionByCode: (code: string) =>
      page
        .locator('.optionsRow:visible')
        .filter({ has: page.locator('.shortName', { hasText: code }) })
        .first(),
    placeField: (field: 'from' | 'to') => {
      const label = field === 'from' ? /^From$/i : /^TO$/i;
      return widgetWrap
        .locator('.fieldWrap')
        .filter({ has: page.getByText(label, { exact: true }) })
        .first();
    },
    placeFieldCode: (field: Locator, code: string) => field.locator('.shortText', { hasText: code }),
    addDepartureDate: widgetWrap.locator('p.addRtnDate:has-text("ADD DEPARTURE DATE")').first(),
    departureBlock: widgetWrap.locator('.startDate, [class*="startDate"]').first(),
    calendarDone: page
      .locator('button.dateDoneBtn:has-text("Done"), button:has-text("Done")')
      .first(),
    searchLoader: page.locator(
      '.loaderWrap, .loading, [class*="loader"], [class*="spinner"], .widgetWrap [class*="load"]'
    ),
  } as const;
}

export type FlightWidgetLocators = ReturnType<typeof createFlightWidgetLocators>;

/** Q2T hotel widget (Add Services → Accommodation) — HotelSelection.js */
export function createHotelWidgetLocators(page: Page) {
  const widgetWrap = page.locator('.widgetWrap.hotelWidget, .widgetField.hotelWidget, .widgetWrap').first();

  return {
    widgetWrap,
    /** Prod may show "Search Accommodation" or "Add Accommodation" on the same addSerBtn. */
    searchAccommodation: page
      .locator('button.addSerBtn')
      .filter({ hasText: /^(Search|Add)\s+Accommodation$/i })
      .first(),
    cityField: widgetWrap.getByText(/^CITY$/i).first(),
    /** Codegen: getByRole('textbox', { name: 'Enter City' }) */
    autocompleteInput: page.getByRole('textbox', { name: /^Enter City$/i }).first(),
    autocompleteOptionByCity: (city: string) =>
      page.getByText(new RegExp(`${city},\\s*${city}`, 'i')).or(
        page.locator('.optionsRow:visible').filter({ hasText: new RegExp(city, 'i') })
      ).first(),
    addCheckInDate: widgetWrap.getByText(/\+?ADD CHECK-IN DATE/i).first(),
    checkInBlock: widgetWrap.locator('.startDate').first(),
    checkOutBlock: widgetWrap.locator('.endDate').first(),
    calendarDone: page
      .locator('button.dateDoneBtn:has-text("Done"), button:has-text("Done")')
      .first(),
    /** Enabled future DayPicker cells — never hardcode weekday names */
    enabledCalendarDays: page.locator(
      '.DayPicker-Day:not(.DayPicker-Day--disabled):not(.DayPicker-Day--outside)'
    ),
    searchLoader: page.locator(
      '.loaderWrap, .loading, [class*="loader"], [class*="spinner"], .widgetWrap [class*="load"]'
    ),
    redirectLoaderText: page.getByText(/Redirecting you to Accommodation selection page/i),
    addCheckInTime: widgetWrap.getByText(/\+?ADD CHECK-IN TIME/i).first(),
    addCheckOutTime: widgetWrap.getByText(/\+?ADD CHECK-OUT TIME/i).first(),
    timePickerWrap: page.locator('.timePickerWrap').first(),
    timeSlots: page.locator('ul.timeSlots:visible li'),
    setTimeButton: page.getByRole('button', { name: /^SET TIME$/i }).first(),
    timeScrollColumns: widgetWrap.locator('ul'),
  } as const;
}

export type HotelWidgetLocators = ReturnType<typeof createHotelWidgetLocators>;

/** B2B MyBiz hotel funnel listing → details → review */
export function createB2BHotelFunnelLocators(page: Page) {
  return {
    hotelCards: page.locator('div.cardLayout'),
    /**
     * B2B hotel-highlight.task: hotel name = font-bold + text-xl.
     * Do NOT click "View Distance" (text-xs + link) — that opens office-distance modal, not details.
     */
    hotelCardTitle: (card: Locator) =>
      card.locator('.font-bold.text-xl, .text-xl.font-bold').first(),
    /**
     * B2B filter rail — convert-filters-response-to-filter-groups createOutOfPolicyFilterGroup
     * ToggleSwitch + label "Exclude Out of Policy Hotels" (customFtr=EX_OOP_HOTELS)
     */
    excludeOutOfPolicyLabel: page.getByText(/Exclude Out of Policy Hotels/i).first(),
    excludeOutOfPolicyCheckbox: page
      .locator('div, label, li, section')
      .filter({ hasText: /Exclude Out of Policy Hotels/i })
      .locator('input[type="checkbox"]')
      .first(),
    noHotelsAvailable: page.getByText(/No Hotels Available/i).first(),
    /** Sold-out property — recoverable; click CTA to return to listing */
    propertySoldOutMessage: page
      .getByText(FUNNEL_DOM_HOTEL_REDIRECT_RULES.detailsFlow.soldOut.messagePattern)
      .first(),
    chooseAnotherHotelButton: page
      .getByRole('button', {
        name: FUNNEL_DOM_HOTEL_REDIRECT_RULES.detailsFlow.soldOut.chooseAnotherCtaPattern,
      })
      .first(),
    listingPageCannotBeLoaded: page.getByText(/Page cannot be loaded/i).first(),
    listingGoBack: page.getByRole('button', { name: /^GO BACK$/i }).first(),
    /** Capture: "BOOK NOW" uppercase on details */
    bookNow: page.getByRole('button', { name: /^BOOK NOW$/i }).first(),
    requestToBook: page.getByRole('button', { name: /Request to Book/i }).first(),
    selectRoom: page.getByRole('button', { name: /^Select$/i }).first(),
    /** Q2T selectNeeded funnel (B2B fare-details-section ADD_TO_ITINERARY) */
    addToItinerary: page.getByRole('button', { name: /^ADD TO ITINERARY$/i }).first(),
    completeBooking: page.getByRole('button', { name: /^COMPLETE BOOKING$/i }).first(),
    sendRequest: page.getByRole('button', { name: /^SEND REQUEST$/i }).first(),
    /** Prefer ADD TO ITINERARY → COMPLETE BOOKING → SEND REQUEST */
    reviewCta: page
      .getByRole('button', { name: /^(ADD TO ITINERARY|COMPLETE BOOKING|SEND REQUEST)$/i })
      .first(),
    /** B2B-Shopfront ReviewShimmer / shimmerLoader while review-component pending */
    reviewShimmer: page
      .locator(
        '.shimmerLoader, .animate-shimmer, [class*="animate-shimmer"], [class*="ReviewShimmer"], [class*="SummaryCardShimmer"]'
      )
      .first(),
    reviewSkeleton: page.locator('[class*="skeleton"], [class*="Skeleton"], .animate-pulse').first(),
    priceBreakup: page.getByText(/PRICE BREAKUP/i).first(),
    hotelInformation: page.getByText(/HOTEL INFORMATION/i).first(),
    travellerOptionsList: page.locator('ul.optnsCtr').first(),
    travellerPaxSelectorLabel: page.locator(
      'ul.optnsCtr label.pax-selector-checkbox, ul.optnsCtr label.rhf-checkbox.pax-selector-checkbox'
    ),
    travellerAddedCounter: page.getByText(/\d+\s*\/\s*\d+\s+added/i).first(),
    travellerExpandedForm: page.locator('.pax-details-sub--form').first(),
    makePrimaryLink: page
      .getByRole('link', { name: /make primary|set as primary|primary traveller/i })
      .first(),

    // ---------------------------------------------------------------------
    // Details screen content (ported from legacy tests/hotelDetailPage.spec.ts)
    // ---------------------------------------------------------------------
    /** Q2T/B2B shows an OKAY acknowledgement between Search Accommodation and the listing */
    okayButton: page.getByRole('button', { name: /^OKAY$/i }).first(),
    /** .loadingSectionModal — Q2T overlay while the funnel redirect resolves */
    searchLoadingModal: page.locator('.loadingSectionModal').first(),
    detailsHotelName: page.getByText(HOTEL_CONTENT.hotelInfo.namePattern).first(),
    detailsHotelImages: page.locator(
      HOTEL_CONTENT.hotelInfo.imageAltWords.map((alt) => `img[alt*="${alt}"]`).join(', ')
    ),
    detailsHotelDescription: page.getByText(HOTEL_CONTENT.hotelInfo.descriptionPattern).first(),
    detailsCheckInOutLabels: page.getByText(HOTEL_CONTENT.hotelInfo.checkInOutPattern),
    detailsRoomTypes: page.getByText(HOTEL_CONTENT.room.typePattern),
    detailsRoomPrices: page.getByText(HOTEL_CONTENT.room.pricePattern),
    /** Select or Book Now — either proves a bookable room rendered */
    detailsRoomCtaButtons: page.getByRole('button', { name: HOTEL_CONTENT.room.ctaPattern }),
    detailsSelectRoomButtons: page.getByRole('button', { name: /Select/i }),
    detailsBookNowButtons: page.getByRole('button', { name: /Book Now/i }),
    detailsPropertyRulesHeading: page.getByText(HOTEL_CONTENT.propertyRules.headingPattern).first(),
    detailsPropertyRulesCheckInOut: page.getByText(HOTEL_CONTENT.propertyRules.checkInOutPattern),
    detailsGuestProfileRules: page.getByText(HOTEL_CONTENT.propertyRules.guestProfilePattern),
    /** Tailwind utility class is the only handle B2B gives these tabs (span.lg\:mr-14) */
    detailsSectionTabs: page.locator('span.lg\\:mr-14'),
    detailsMainContent: page.locator('main, [role="main"]').first(),
    detailsReviewsTab: page.getByText(HOTEL_CONTENT.sections.reviewsTabPattern).first(),

    // ---------------------------------------------------------------------
    // Reviews section on the details screen
    // (legacy tests/hotelDetailPageReviewSection.spec.ts)
    // ---------------------------------------------------------------------
    reviewsOverallRatingWord: page.getByText(HOTEL_CONTENT.reviews.ratingWordPattern).first(),
    reviewsRatingScores: page.getByText(HOTEL_CONTENT.reviews.scorePattern),
    reviewsRatingCountLabels: page.getByText(HOTEL_CONTENT.reviews.countLabelPattern),
    reviewsRatingCategories: page.getByText(HOTEL_CONTENT.reviews.ratingWordPattern),
    reviewsRatingPercentages: page.getByText(HOTEL_CONTENT.reviews.percentagePattern),
    reviewsUserReviewsHeading: page.getByText(HOTEL_CONTENT.reviews.userReviewsHeadingPattern).first(),
    reviewsSectionHeading: page.getByText(HOTEL_CONTENT.reviews.sectionHeadingPattern).first(),
    reviewsBodyTexts: page.getByText(HOTEL_CONTENT.reviews.bodyKeywordPattern),
    reviewsContentKeywords: page.getByText(HOTEL_CONTENT.reviews.contentKeywordPattern),
    reviewsTitles: page.getByText(HOTEL_CONTENT.reviews.titlePattern),
    reviewsAnyReviewNodes: page.getByText(HOTEL_CONTENT.reviews.anyReviewPattern),
    /** Date-agnostic — never pin a month or year, UAT review content rotates */
    reviewsReviewerDates: page.getByText(HOTEL_CONTENT.reviews.datePattern),
    reviewsReadAllLink: page.getByText(HOTEL_CONTENT.reviews.readAllPattern).first(),
    reviewsReadAllLinks: page.getByText(HOTEL_CONTENT.reviews.readAllPattern),

    // ---------------------------------------------------------------------
    // Review/booking page rating widgets (legacy tests/hotelReviewPage.spec.ts)
    // ---------------------------------------------------------------------
    /** Aggregate score rendered alone in its own node, e.g. "3.9" */
    reviewPageExactRatingScore: page.getByText(HOTEL_CONTENT.reviews.exactScorePattern),
    reviewPageRatingWords: page.getByText(HOTEL_CONTENT.reviews.ratingWordPatternWithFair),
    reviewPageStarElements: page.locator(
      `${classContainsSelector(HOTEL_CONTENT.reviews.starClassWords)}, svg[class*="star"], [aria-label*="star" i]`
    ),
    reviewPageReviewOrRatingText: page.getByText(HOTEL_CONTENT.reviews.reviewOrRatingPattern),
    reviewPageRatingContainers: page.locator(
      classContainsSelector(HOTEL_CONTENT.reviews.distributionClassWords)
    ),
    reviewPagePercentages: page.getByText(HOTEL_CONTENT.reviews.percentagePattern),
    reviewPageProgressBars: page.locator(
      `${classContainsSelector(HOTEL_CONTENT.reviews.progressClassWords)}, [role="progressbar"], [aria-valuenow]`
    ),
    reviewPageCategoryLabels: page.getByText(HOTEL_CONTENT.reviews.categoryLabelPattern),
    /**
     * Remarks box on the review page. Codegen recorded getByLabel('', { exact: true }):
     * the field has an empty <label>, so neither name nor testid is usable.
     */
    reviewPageRemarksInput: page.getByLabel('', { exact: true }).first(),
    reviewPageTextboxes: page.getByRole('textbox'),
    reviewPageProceedForReview: page
      .getByRole('button', { name: HOTEL_CONTENT.addToItinerary.proceedForReviewPattern })
      .first(),
  } as const;
}

export type B2BHotelFunnelLocators = ReturnType<typeof createB2BHotelFunnelLocators>;

/**
 * B2B hotel listing filter rail + result cards (legacy tests/searchPageTest.spec.ts).
 * Filters are org/inventory dependent — every accessor is probe-then-act, never assumed present.
 */
export function createHotelListingFilterLocators(page: Page) {
  return {
    selectFiltersHeading: page.getByText(HOTEL_CONTENT.listing.selectFiltersHeading).first(),
    /** Filter rows render as <span> with the label as text (no checkbox role) */
    filterByLabel: (label: string) =>
      page.locator('span').filter({ hasText: label }).first(),
    /** Legacy result probe — any div whose text starts with "Hotel" */
    hotelResultCards: page.locator('div').filter({ hasText: HOTEL_CONTENT.listing.resultCardPattern }),
    /** Canonical B2B card wrapper — same selector the sanity spec uses */
    hotelCards: page.locator('div.cardLayout'),
    okayButton: page.getByRole('button', { name: /^OKAY$/i }).first(),
    listingPageCannotBeLoaded: page.getByText(/Page cannot be loaded/i).first(),
  } as const;
}

export type HotelListingFilterLocators = ReturnType<typeof createHotelListingFilterLocators>;

/**
 * MMT-hosted Personal Travel hotel booking (legacy tests/personal.spec.ts).
 * Different surface from the B2B corporate funnel: MMT widget markup, .cirLoaderWpr loader,
 * Request to Book / Book Now, then an OKAY acknowledgement. Stops before Complete Booking.
 */
export function createPersonalTravelHotelLocators(page: Page) {
  const personal = HOTEL_CONTENT.personalTravel;

  return {
    personalTravelEntry: page
      .locator('.startTripWrap .card')
      .filter({ hasText: /personal\s+travel/i })
      .first()
      .or(
        page.getByText(
          /personal\s+travel|corporate benefits for your.*personal travel|Get corporate benefits for/i
        )
      )
      .first(),
    hotelsTab: page.getByText(personal.hotelsTabText).first(),
    startBookingButton: page.getByRole('button', { name: /Start booking/i }).first(),
    /** MMT city field renders its placeholder as the div's only text */
    cityField: page.locator('div').filter({ hasText: personal.cityPlaceholderPattern }).first(),
    cityInput: page.getByTestId('textInput').first(),
    /** Autosuggest row — Dom often concatenated; Int uses exact city label */
    cityOptionByText: (optionText: string, exact = false) =>
      page.getByText(optionText, exact ? { exact: true } : undefined).first(),
    searchButton: page.getByRole('button', { name: /^SEARCH$/i }).first(),
    /** Guest stepper + (codegen: getByText('+').first()) */
    guestPlusButton: page.getByText('+').first(),
    /** .cirLoaderWpr — appears then detaches while MMT fetches the listing */
    searchLoader: page.locator('.cirLoaderWpr').first(),
    hotelCards: page.locator('div.cardLayout'),
    requestToBookButton: page.getByRole('button', { name: /Request to Book/i }).first(),
    bookNowButton: page.getByRole('button', { name: /^Book Now$/i }).first(),
    okayButton: page.getByRole('button', { name: /^OKAY$/i }).first(),
    /** Dom stops before click; Int Personal peeks payment then closes */
    completeBookingButton: page.getByRole('button', { name: /^Complete Booking$/i }).first(),
    cancelButton: page.getByRole('button', { name: /^Cancel$/i }).first(),
    /** "Confirm this room?" non-refundable interstitial */
    confirmRoomHeading: page.getByText(/Confirm this room\?/i).first(),
    nonRefundableRateText: page.getByText(/non-refundable rate/i).first(),
    continueBookingButton: page.getByRole('button', { name: /CONTINUE BOOKING/i }).first(),
    /** Calendar — day cells are gridcells labelled "Tue Dec 16 2025" */
    calendarDayByLabel: (label: string) => page.getByRole('gridcell', { name: label }).first(),
    calendarDayCells: page.getByRole('gridcell'),
    enabledCalendarDays: page.locator(
      '.DayPicker-Day:not(.DayPicker-Day--disabled):not(.DayPicker-Day--outside)'
    ),
    /** Button displays "Done" but is labelled "Confirm date selection" */
    confirmDateSelection: page.getByRole('button', { name: /Confirm date selection/i }).first(),
    calendarDone: page.getByRole('button', { name: /^Done$/i }).first(),
  } as const;
}

export type PersonalTravelHotelLocators = ReturnType<typeof createPersonalTravelHotelLocators>;

/**
 * MMT Personal Travel → Flights (international) — codegen + hotel personal entry pattern.
 * Stops at listing/review via FlightFunnelListingPage; pay CTA is assert-only.
 */
export function createPersonalTravelFlightLocators(page: Page) {
  return {
    personalTravelEntry: page
      .locator('.startTripWrap .card')
      .filter({ hasText: /personal\s+travel/i })
      .first()
      .or(
        page.getByText(
          /personal\s+travel|corporate benefits for your.*personal travel|Get corporate benefits for/i
        )
      )
      .first(),
    flightsTab: page.getByText(/^Flights$/i).first(),
    startBookingButton: page.getByRole('button', { name: /Start booking/i }).first(),
    internationalTab: page.getByText(/^INTERNATIONAL$/i).first(),
    domesticTab: page.getByText(/^DOMESTIC$/i).first(),
    oneWayTab: page.getByText(/^ONE WAY$/i).first(),
    roundTripTab: page.getByText(/^ROUND TRIP$/i).first(),
    fromField: page.getByRole('paragraph').filter({ hasText: /^FROM$/i }).first(),
    fromFieldAlt: page.locator('div').filter({ hasText: /^FROM$/ }).nth(1),
    toField: page.getByRole('paragraph').filter({ hasText: /^TO$/i }).first(),
    toFieldAlt: page.getByRole('paragraph').filter({ hasText: /^TO$/i }).first(),
    fromInput: page.getByRole('textbox', { name: /Enter From City/i }).first(),
    toInput: page.getByRole('textbox', { name: /Enter To City/i }).first(),
    cityOptionByText: (text: string | RegExp) => page.getByText(text).first(),
    addDepartureDate: page.getByText(/\+?ADD DEPARTURE DATE/i).first(),
    travellerAndClass: page.getByText(/Traveller\s*&\s*Class/i).first(),
    /** Popover APPLY — must click before SEARCH FLIGHT */
    travellerApply: page.getByRole('button', { name: /^APPLY$/i }).first(),
    /**
     * Adults(12y+) row digit chips — screenshot: 1–11 in popover.
     * Scope under ADULTS label so we don't hit CHILDREN/INFANTS "1".
     */
    adultCountChip: (n: number) =>
      page
        .locator('div, section, li')
        .filter({ hasText: /ADULTS\s*\(/i })
        .getByText(new RegExp(`^${n}$`), { exact: true })
        .first(),
    searchFlightButton: page
      .getByRole('button', { name: /^SEARCH FLIGHTS?$/i })
      .first(),
    nextMonth: page.getByRole('button', { name: /^Next Month$/i }).first(),
  } as const;
}

export type PersonalTravelFlightLocators = ReturnType<typeof createPersonalTravelFlightLocators>;

/** Q2T home/dashboard — overlays block Work Travel click (new user product tour) */
export function createDashboardLocators(page: Page) {
  return {
    startTripCard: page.locator('.startTripWrap .card').first(),
    /** Second home card — Personal Travel (Landing.js startTripWrap) */
    personalTravelCard: page
      .locator('.startTripWrap .card')
      .filter({ hasText: /personal\s+travel/i })
      .first(),
    announcementsOkay: page.getByRole('button', { name: 'Okay' }),
    bottomSheet: page.locator('.bottomSheet').first(),
    bottomSheetBackdrop: page.locator('.bottomSheetBackdrop').first(),
    welcomeTourHeading: page.getByText(/Welcome,/i).first(),
    welcomeTourClose: page
      .locator('.bottomSheet .closeCross, .bottomSheet .closeBtn, .bottomSheet [class*="close"]')
      .first(),
    hamburgerBackdrop: page.locator('.hamburgerBackdrop').first(),
  } as const;
}

export type DashboardLocators = ReturnType<typeof createDashboardLocators>;

export type OverlayDismissResult = {
  dismissed: string[];
  failed: string[];
};
