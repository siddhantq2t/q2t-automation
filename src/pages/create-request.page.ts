/**
 * Create Request Page Object
 * Based on Corp-Q2T-UI CreateRequest container
 * File: src/client/desktop/containers/CreateRequest/CreateRequest.js
 */

import { Page, Locator, expect } from '@playwright/test';
import { BasePage } from './base.page';
import { ROUTES, API_ENDPOINTS } from '../config/constants';
import { FUNNEL_INT_SANITY, FUNNEL_DOM_HOTEL_SANITY } from '../config/funnel-test-data';
import { createQ2TFunnelLocators } from '../config/funnel-locators';
import { waitForRequisitionApi } from '../utils/api-waits';
import { selectCalendarDates, clickDayPickerDate, toLocalIsoDate, parseLocalIsoDate } from '../utils/date-helpers';
import logger from '../utils/logger';
import { BEFieldInfoModel, TravelInfoResponse } from '../models/requisition.models';
import {
  buildTravelFormPlan,
  isPlaceholderBookingLabel,
  isPlaceholderBookingOption,
} from '../utils/travel-info-form';
import { completeQ2TPassportStepIfShown } from '../utils/funnel-passport-form-fill';
import { assertNoQ2TAppError, waitAndFailOnQ2TAppError } from '../utils/q2t-app-errors';
import {
  assertProductionSubmitBlocked,
  installProdSubmitNetworkGuard,
} from '../utils/prod-submit-guard';
import { dismissDuplicateRequestModalIfShown } from '../utils/modal-handlers';
import { T, PAUSE } from '../config/timeouts';

export class CreateRequestPage extends BasePage {
  // Travel Type Tabs
  private readonly domesticTab: Locator;
  private readonly internationalTab: Locator;
  
  // Booking For Dropdown
  private readonly bookingForDropdown: Locator;
  private readonly bookingForOptions: Locator;
  
  // Trip Type Dropdown
  private readonly tripTypeDropdown: Locator;
  private readonly tripTypeOptions: Locator;
  
  // Date Selectors
  private readonly startDateInput: Locator;
  private readonly returnDateInput: Locator;
  
  // Traveler Section
  private readonly addTravellerButton: Locator;
  private readonly travellerSearchInput: Locator;
  private readonly travellerList: Locator;
  private readonly selectedTravellers: Locator;
  
  // Passport Section (International Only)
  private readonly passportSection: Locator;
  private readonly passportNumberInput: Locator;
  private readonly passportExpiryInput: Locator;
  
  // Action Buttons
  private readonly continueButton: Locator;
  private readonly saveAsDraftButton: Locator;
  private readonly cancelButton: Locator;
  
  // Add Services Section
  private readonly addServicesSection: Locator;
  private readonly addServicesHeading: Locator;
  private readonly serviceTiles: Locator;
  private readonly proceedForReviewButton: Locator;
  
  // Validation Messages
  private readonly errorMessage: Locator;
  private readonly validationMessage: Locator;
  
  // Page Title - funnel-source-map: q2t.createRequest
  private readonly pageTitle: Locator;

  /** Central funnel locators — edit config/funnel-locators.ts on UI change */
  private readonly funnel: ReturnType<typeof createQ2TFunnelLocators>;

  constructor(page: Page) {
    super(page);
    this.funnel = createQ2TFunnelLocators(page);

    // Travel Type Tabs - funnel-source-map: q2t.createRequest
    this.domesticTab = this.funnel.domesticTab;
    this.internationalTab = this.funnel.internationalTab;
    
    // Booking For - Verified via MCP: SelectBox component (custom dropdown, not <select>)
    // SelectBox structure: div.selectOuter > div.selectWrap (clickable, has onClick) > label + p.selectOutput
    // The selectWrap div is the clickable element - it has the onClick handler
    // Find selectWrap that directly contains a label with "Booking for" text
    // Using :has() to find the parent selectWrap of the label
    this.bookingForDropdown = this.funnel.bookingForDropdown;
    this.bookingForOptions = this.funnel.bookingForOptions;
    
    // Trip Type - Conditionally visible based on bookingFor.showTripType (also custom SelectBox)
    this.tripTypeDropdown = page.locator('div.selectWrap:has-text("Trip Type"), [id="tripType"]').first();
    this.tripTypeOptions = page.locator('ul#tripType li, [id="tripType"] li');
    
    // Dates - DateSelect component (custom date picker, not standard input)
    // DateSelect uses div.dateField (clickable) - shows "+ADD TRIP START DATE" or formatted date
    this.startDateInput = this.funnel.startDateInput;
    this.returnDateInput = this.funnel.returnDateInput;
    
    // Travellers - Verified via MCP: Span "+ Add Traveller(s) to Group"
    // It's a <span className="addMoreTrl">, not a button
    // Conditionally rendered: showAddButton && addedTravellerList.length === 0
    this.addTravellerButton = page.locator('span.addMoreTrl:has-text("+ Add Traveller(s) to Group"), span:has-text("+ Add Traveller(s) to Group")').first();
    // Modal elements
    this.travellerSearchInput = page.locator('input[placeholder*="Enter Name/Email/Employee Id"], input[placeholder*="Search"]').first();
    this.travellerList = page.locator('ul#ulContainer li, .travellerDwn ul li').first();
    // Selected travellers - Verified via MCP: div.addedWrap > p.tagWrap > div.addedTravellerTag
    this.selectedTravellers = page.locator('div.addedWrap, div.addedTravellerTag, p.tagWrap').first();
    
    // Passport - Only visible for International travel
    this.passportSection = page.locator('div:has-text("Passport Details"), [class*="passport"]').first();
    this.passportNumberInput = page.locator('input[name*="passportNumber"], input[placeholder*="Passport Number"]');
    this.passportExpiryInput = page.locator('input[name*="passportExpiry"], input[placeholder*="Passport Expiry"]');
    
    // Buttons - Verified via MCP: "Create Itinerary" button
    this.continueButton = this.funnel.createItineraryButton;
    this.saveAsDraftButton = page.locator('button:has-text("Save as Draft")');
    this.cancelButton = page.locator('button:has-text("Cancel")');
    
    // Add Services Section - Verified via MCP: h2 "Add Services", div.addSerWrap
    this.addServicesSection = this.funnel.addServicesSection;
    this.addServicesHeading = this.funnel.addServicesHeading;
    this.serviceTiles = this.funnel.serviceTiles;
    this.proceedForReviewButton = this.funnel.proceedForReview;
    
    // Validation - Verified via MCP: div.noteTosat for errorMessage, p.searchTypeErrorText for groupError
    this.errorMessage = page.locator('div.noteTosat, p.searchTypeErrorText').first();
    this.validationMessage = page.locator('[class*="validation"], [class*="message"]').first();
    
    // Page Title - Verified via MCP: "Travel Information" heading
    this.pageTitle = this.funnel.pageTitle;
  }

  /**
   * Verify page loaded successfully
   */
  async verifyPageLoaded(): Promise<void> {
    await this.page.waitForLoadState('domcontentloaded');
    // Check if redirected to external system
    const currentUrl = this.page.url();
    if (currentUrl.includes('happayredirect') || currentUrl.includes('external')) {
      logger.warn('[CREATE REQUEST] Detected external redirect - UI tests may not be applicable');
      throw new Error('External redirect detected. UI tests for this page are not applicable.');
    }
    // Verify page title is visible
    await this.pageTitle.waitFor({ state: 'visible', timeout: T.element });
    logger.info('[CREATE REQUEST] Page loaded successfully');
  }

  /**
   * Navigate to Create Request page
   */
  async navigate(): Promise<void> {
    await this.goto(ROUTES.CREATE_REQUEST);
    await this.waitForPageLoad();
    logger.info('[CREATE REQUEST] Navigated to create request page');
  }

  /**
   * Select Travel Type (Domestic/International) only if tab not already active
   */
  async selectTravelTypeIfNeeded(type: 'D' | 'I'): Promise<boolean> {
    const tab = type === 'D' ? this.domesticTab : this.internationalTab;
    const className = (await tab.getAttribute('class')) ?? '';
    if (/\bactive\b/i.test(className)) {
      logger.info(
        `[CREATE REQUEST] ${type === 'I' ? 'International' : 'Domestic'} already selected — skip tab click`
      );
      return false;
    }
    await this.selectTravelType(type);
    return true;
  }

  /**
   * Select Travel Type (Domestic/International)
   */
  async selectTravelType(type: 'D' | 'I'): Promise<void> {
    if (type === 'D') {
      await this.domesticTab.click();
      logger.info('[CREATE REQUEST] Selected Domestic travel');
    } else {
      await this.internationalTab.click();
      logger.info('[CREATE REQUEST] Selected International travel');
    }
    await this.page.waitForTimeout(PAUSE.short);
  }

  private async getBookingForDisplayText(): Promise<string> {
    const inner = this.bookingForDropdown.locator('.selectOutput, p.selectOutput').first();
    if (await inner.isVisible({ timeout: T.probeFast }).catch(() => false)) {
      return ((await inner.textContent()) ?? '').trim();
    }
    return ((await this.bookingForDropdown.textContent()) ?? '').trim();
  }

  /**
   * Open Booking for dropdown and pick first real employee (prefer "(self)" row).
   * Never selects "--- Select ---" placeholder.
   */
  async selectFirstValidBookingForFromUi(preferSelf = true): Promise<string> {
    await this.bookingForDropdown.scrollIntoViewIfNeeded();
    await this.bookingForDropdown.click();
    await this.bookingForOptions.first().waitFor({ state: 'visible', timeout: T.element });

    if (preferSelf) {
      const selfOption = this.bookingForOptions.filter({ hasText: /\(self\)/i }).first();
      if (await selfOption.isVisible({ timeout: T.probe }).catch(() => false)) {
        const label = ((await selfOption.textContent()) ?? '').trim();
        if (!isPlaceholderBookingLabel(label)) {
          await selfOption.click();
          await this.page.waitForTimeout(PAUSE.tiny);
          logger.info(`[CREATE REQUEST] Booking for selected from UI (self): ${label}`);
          return label;
        }
      }
    }

    const options = await this.bookingForOptions.all();
    for (const option of options) {
      const label = ((await option.textContent()) ?? '').replace(/\s+/g, ' ').trim();
      if (isPlaceholderBookingLabel(label)) {
        continue;
      }
      await option.click();
      await this.page.waitForTimeout(PAUSE.tiny);
      logger.info(`[CREATE REQUEST] Booking for selected from UI: ${label}`);
      return label;
    }

    throw new Error('Booking for dropdown has no valid employee option (only placeholder)');
  }

  /**
   * Pick booking-for from travelInfo.requisitionFor — matches org-specific UI labels
   */
  async selectBookingForFromApiOption(option: BEFieldInfoModel): Promise<boolean> {
    const current = await this.getBookingForDisplayText();
    if (!isPlaceholderBookingLabel(current)) {
      const name = (option.name || option.label || '').trim();
      const key = String(option.key ?? option.id ?? option.value ?? '').toUpperCase();
      const alreadySet =
        (key === 'M' && /\(self\)/i.test(current)) ||
        (name && !isPlaceholderBookingOption(option) && current.toLowerCase().includes(name.toLowerCase()));
      if (alreadySet) {
        logger.info(`[CREATE REQUEST] Booking for already "${current}" — skip (API key=${key || 'n/a'})`);
        return false;
      }
    }

    if (isPlaceholderBookingOption(option)) {
      logger.warn(
        `[CREATE REQUEST] API default bookingFor is placeholder "${option.name || option.label}" — picking first real employee from UI`
      );
      await this.selectFirstValidBookingForFromUi(true);
      return true;
    }

    const name = (option.name || option.label || '').trim();
    const key = String(option.key ?? option.id ?? option.value ?? '').toUpperCase();

    await this.bookingForDropdown.scrollIntoViewIfNeeded();
    await this.bookingForDropdown.click();
    await this.bookingForOptions.first().waitFor({ state: 'visible', timeout: T.element });

    let target = this.bookingForOptions.filter({ hasNotText: /^---\s*select\s*---$/i }).first();
    if (key === 'M' || name.toLowerCase() === 'myself') {
      target = this.bookingForOptions.filter({ hasText: /\(self\)/i }).first();
    } else if (name) {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      target = this.bookingForOptions.filter({ hasText: new RegExp(escaped, 'i') }).first();
    }

    await target.click();
    await this.page.waitForTimeout(PAUSE.tiny);
    const uiLabel = await this.getBookingForDisplayText();
    if (isPlaceholderBookingLabel(uiLabel)) {
      await this.selectFirstValidBookingForFromUi(true);
      return true;
    }
    logger.info(`[CREATE REQUEST] Booking for set from travelInfo API → UI: ${uiLabel || name || key}`);
    return true;
  }

  /** Ensure Booking for is a real employee before Create Itinerary */
  async ensureValidBookingForSelected(): Promise<void> {
    const current = await this.getBookingForDisplayText();
    if (!isPlaceholderBookingLabel(current)) {
      return;
    }
    logger.warn(`[CREATE REQUEST] Booking for still placeholder "${current}" — selecting employee`);
    await this.selectFirstValidBookingForFromUi(true);
  }

  async selectTripTypeFromApiOption(option: BEFieldInfoModel): Promise<boolean> {
    const name = (option.name || option.label || '').trim();
    if (!(await this.tripTypeDropdown.isVisible({ timeout: T.probe }).catch(() => false))) {
      logger.info('[CREATE REQUEST] Trip type dropdown not visible — skip');
      return false;
    }
    await this.tripTypeDropdown.click();
    await this.tripTypeOptions.first().waitFor({ state: 'visible', timeout: T.probeLong });
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    await this.tripTypeOptions.filter({ hasText: new RegExp(escaped, 'i') }).first().click();
    await this.page.waitForTimeout(PAUSE.tiny);
    logger.info(`[CREATE REQUEST] Selected trip type from travelInfo API: ${name}`);
    return true;
  }

  /**
   * Configure Travel Information from GET /requisition/travelInfo (org-specific labels).
   */
  async configureFromTravelInfo(
    response: TravelInfoResponse,
    options: { preferInternational?: boolean } = {}
  ): Promise<string[]> {
    const travelInfo = response.data?.travelInfo;
    if (!travelInfo) {
      throw new Error('travelInfo missing in /requisition/travelInfo response');
    }

    const plan = buildTravelFormPlan(travelInfo, options);
    const notes = [...plan.notes];

    if (plan.travelType && !plan.skipTravelType) {
      const changed = await this.selectTravelTypeIfNeeded(plan.travelType);
      if (!changed) {
        notes.push(
          `${plan.travelType === 'I' ? 'International' : 'Domestic'} tab already active in UI`
        );
      }
    }

    if (!plan.skipBookingFor) {
      if (plan.bookingFor) {
        await this.selectBookingForFromApiOption(plan.bookingFor);
      } else {
        await this.ensureValidBookingForSelected();
      }
    }

    if (plan.tripType && !plan.skipTripType) {
      await this.selectTripTypeFromApiOption(plan.tripType);
    }

    return notes;
  }

  /** DateSelect.js — .dateSelectWrap (NOT dateWrap). Empty state: +ADD TRIP START DATE */
  async hasTravelDateFieldsVisible(): Promise<boolean> {
    if (await this.funnel.dateSelectWrap.isVisible({ timeout: T.probe }).catch(() => false)) {
      return true;
    }
    return this.page
      .getByText(/\+?\s*ADD TRIP START DATE/i)
      .first()
      .isVisible({ timeout: T.probe })
      .catch(() => false);
  }

  async getTravelDateRangeError(): Promise<string | null> {
    const err = this.funnel.tripDateRangeError;
    if (!(await err.isVisible({ timeout: T.probeFast }).catch(() => false))) {
      return null;
    }
    return ((await err.textContent()) ?? '').trim() || null;
  }

  async getTravellerValidationError(): Promise<string | null> {
    const err = this.page
      .locator('p.searchTypeErrorText, span.selecterrorText.notAddedError')
      .filter({ hasText: /traveller/i })
      .first();
    if (!(await err.isVisible({ timeout: T.probeFast }).catch(() => false))) {
      return null;
    }
    return ((await err.textContent()) ?? '').trim() || null;
  }

  /**
   * API (isTripWithRange) + UI (DateSelect visible) — UI wins when DateSelect is in DOM.
   * CreateRequest.js: isTripWithRange → DateSelect; captureTravelInfoData validates both dates.
   *
   * Trip-range rule (Inspector capture):
   * - If Trip Start/End visible → set desired dates HERE first (Next Month → gridcell).
   * - Add Services calendar then opens constrained to that range.
   * - If Trip range not shown → skip here; pick dates only on Add Services calendar.
   */
  async configureTripDatesFromTravelInfo(
    requiresTripDates: boolean,
    startDate: string,
    endDate?: string
  ): Promise<string | null> {
    const uiVisible = await this.hasTravelDateFieldsVisible();

    if (!uiVisible && requiresTripDates) {
      await this.funnel.dateSelectWrap.waitFor({ state: 'visible', timeout: T.element }).catch(() => null);
    }
    const uiReady = await this.hasTravelDateFieldsVisible();

    if (!uiReady) {
      if (requiresTripDates) {
        logger.warn('[CREATE REQUEST] API requires trip dates but DateSelect not in UI yet');
      } else {
        logger.info(
          '[CREATE REQUEST] No trip range UI — dates will be selected on Add Services calendar only'
        );
      }
      return requiresTripDates ? 'skipped-no-date-fields-in-ui' : 'skipped-no-date-fields-in-ui';
    }

    if (!requiresTripDates) {
      logger.info('[CREATE REQUEST] DateSelect visible despite isTripWithRange=false — filling (UI truth)');
    } else {
      logger.info(
        `[CREATE REQUEST] Trip range visible — set ${startDate} → ${endDate ?? startDate} before Add Services`
      );
    }

    await this.setTravelDates(startDate, endDate ?? startDate);

    const dateErr = await this.getTravelDateRangeError();
    if (dateErr) {
      throw new Error(`Trip date range invalid after fill: ${dateErr}`);
    }
    return null;
  }

  /** @deprecated use configureTripDatesFromTravelInfo */
  async setTravelDatesIfAllowed(
    skipDates: boolean,
    startDate: string,
    returnDate?: string
  ): Promise<string | null> {
    return this.configureTripDatesFromTravelInfo(!skipDates, startDate, returnDate);
  }

  /**
   * Select Booking For option
   * SelectBox is a custom dropdown - need to click to open, then select option
   */
  async selectBookingFor(option: 'M' | 'O' | 'B'): Promise<void> {
    // Click the dropdown to open it
    await this.bookingForDropdown.click();
    await this.page.waitForTimeout(PAUSE.tiny);
    
    // Select the option from the list (ul#bookingFor li)
    const optionElement = this.bookingForOptions.filter({ hasText: new RegExp(option, 'i') }).first();
    await optionElement.click();
    await this.page.waitForTimeout(PAUSE.tiny);
    logger.info(`[CREATE REQUEST] Selected booking for: ${option}`);
  }

  /**
   * Select Trip Type
   * SelectBox is a custom dropdown - need to click to open, then select option
   */
  async selectTripType(type: 'O' | 'R' | 'M'): Promise<void> {
    // Click the dropdown to open it
    await this.tripTypeDropdown.click();
    await this.page.waitForTimeout(PAUSE.tiny);
    
    // Select the option from the list (ul#tripType li)
    const optionElement = this.tripTypeOptions.filter({ hasText: new RegExp(type, 'i') }).first();
    await optionElement.click();
    await this.page.waitForTimeout(PAUSE.tiny);
    logger.info(`[CREATE REQUEST] Selected trip type: ${type}`);
  }

  /**
   * DateSelect.js — click Trip Start Date → DayPicker Next Month → gridcell range.
   * Uses absolute ISO dates (capture: Next Month × N then gridcell "Mon Mar 08").
   */
  async setTravelDates(startDate: string, returnDate?: string): Promise<void> {
    if (!(await this.hasTravelDateFieldsVisible())) {
      logger.info('[CREATE REQUEST] setTravelDates — no DateSelect in UI, skip');
      return;
    }

    const startField = this.startDateInput;
    await startField.scrollIntoViewIfNeeded();
    // Capture: click Trip Start Date / +ADD TRIP START DATE
    if (await startField.getByText(/Trip Start Date|\+ADD TRIP START DATE/i).first().isVisible({ timeout: T.probe }).catch(() => false)) {
      await startField.getByText(/Trip Start Date|\+ADD TRIP START DATE/i).first().click();
    } else {
      await startField.click();
    }
    await this.funnel.dateSelectPopup.waitFor({ state: 'visible', timeout: T.element });

    const start = parseLocalIsoDate(startDate);
    const end = returnDate ? parseLocalIsoDate(returnDate) : start;

    await clickDayPickerDate(this.page, start, 'trip start');
    await clickDayPickerDate(this.page, end, 'trip end');

    if (await this.page.getByRole('button', { name: /^Done$/i }).first().isVisible({ timeout: T.probe }).catch(() => false)) {
      await this.page.getByRole('button', { name: /^Done$/i }).first().click();
      await this.page.waitForTimeout(PAUSE.short);
    } else {
      await this.page.keyboard.press('Escape').catch(() => {});
      await this.page.waitForTimeout(PAUSE.tiny);
    }

    const startLabelVisible = await startField
      .getByText(/Trip Start Date/i)
      .isVisible({ timeout: T.probeLong })
      .catch(() => false);
    if (!startLabelVisible) {
      logger.warn('[CREATE REQUEST] Trip start not confirmed after calendar — retry once via day offsets');
      await startField.click();
      await this.funnel.dateSelectPopup.waitFor({ state: 'visible', timeout: T.probeLong }).catch(() => null);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const daysFromToday = Math.max(
        1,
        Math.ceil((start.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
      );
      const daysAfterStart = Math.max(
        1,
        Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24))
      );
      await selectCalendarDates(this.page, daysFromToday, daysAfterStart);
    }

    logger.info(
      `[CREATE REQUEST] Trip dates set via DateSelect: ${toLocalIsoDate(start)}${
        returnDate ? ` → ${toLocalIsoDate(end)}` : ''
      }`
    );
  }

  /**
   * Open Add Travellers modal
   */
  async openAddTravellersModal(): Promise<void> {
    await this.addTravellerButton.click();
    await this.page.waitForTimeout(PAUSE.short);
    // Wait for modal to be visible
    await this.page.locator('.travellerDwn').waitFor({ state: 'visible', timeout: T.probeLong });
    logger.info('[CREATE REQUEST] Opened Add Travellers modal');
  }

  /**
   * Search for traveller in modal
   */
  async searchTraveller(searchQuery: string): Promise<void> {
    await this.travellerSearchInput.fill(searchQuery);
    await this.page.waitForTimeout(PAUSE.medium); // Wait for search results
    logger.info(`[CREATE REQUEST] Searched for traveller: ${searchQuery}`);
  }

  /**
   * Add traveller from search results by clicking plus icon
   */
  async addTravellerFromSearch(index: number = 0): Promise<void> {
    // Find the plus icon (circlePlusIcon) next to the traveller in search results
    const travellerItems = this.page.locator('ul#ulContainer li, .travellerDwn ul li');
    const count = await travellerItems.count();
    if (count === 0) {
      throw new Error('No traveller search results found');
    }
    
    // Click the plus icon for the specified traveller (default: first one)
    const travellerItem = travellerItems.nth(index);
    const plusIcon = travellerItem.locator('.circlePlusIcon, [class*="plus"], button:has-text("+")').first();
    await plusIcon.click();
    await this.page.waitForTimeout(PAUSE.short);
    logger.info(`[CREATE REQUEST] Added traveller from search results (index: ${index})`);
  }

  /**
   * Click "Add Travellers to group" button in modal
   */
  async clickAddTravellersToGroup(): Promise<void> {
    const addButton = this.page.locator('button:has-text("add Travellers to group"), button:has-text("Add Travellers to group")');
    await addButton.click();
    await this.page.waitForTimeout(PAUSE.short);
    logger.info('[CREATE REQUEST] Clicked Add Travellers to group');
  }

  /**
   * Get selected travellers count
   */
  async getSelectedTravellersCount(): Promise<number> {
    const selectedTags = this.page.locator('div.addedTravellerTag.tag-list-item');
    return await selectedTags.count();
  }

  /**
   * Check if error message is visible
   */
  async hasErrorMessage(): Promise<boolean> {
    const errorMsg = this.page.locator('div.noteTosat, p.searchTypeErrorText');
    return await errorMsg.isVisible().catch(() => false);
  }

  /**
   * Get error message text
   */
  async getErrorMessageText(): Promise<string | null> {
    const errorMsg = this.page.locator('div.noteTosat, p.searchTypeErrorText');
    const isVisible = await errorMsg.isVisible().catch(() => false);
    if (isVisible) {
      return await errorMsg.textContent();
    }
    return null;
  }

  /**
   * Add Traveller by search (complete flow)
   */
  async addTraveller(searchQuery: string): Promise<void> {
    await this.openAddTravellersModal();
    await this.searchTraveller(searchQuery);
    await this.addTravellerFromSearch(0);
    await this.clickAddTravellersToGroup();
  }

  /**
   * Fill Passport Details (for International travel)
   */
  async fillPassportDetails(passportNumber: string, expiryDate: string): Promise<void> {
    await this.passportNumberInput.fill(passportNumber);
    await this.passportExpiryInput.fill(expiryDate);
    logger.info('[CREATE REQUEST] Filled passport details');
  }

  /**
   * Click Continue to Services
   */
  async clickContinue(): Promise<void> {
    await this.continueButton.click();
    logger.info('[CREATE REQUEST] Clicked Continue to Services');
    
    // Wait for navigation
    await this.page.waitForTimeout(PAUSE.long);
  }

  /**
   * Save as Draft
   */
  async saveAsDraft(): Promise<void> {
    await this.saveAsDraftButton.click();
    logger.info('[CREATE REQUEST] Saved as draft');
  }

  /**
   * Complete Basic Travel Info Form
   * This is the main workflow for Step 1
   */
  async fillTravelInfo(data: {
    travelType: 'D' | 'I';
    bookingFor: 'M' | 'O' | 'B';
    tripType: 'O' | 'R' | 'M';
    startDate: string;
    returnDate?: string;
    additionalTravellers?: string[];
    passportNumber?: string;
    passportExpiry?: string;
  }): Promise<void> {
    logger.info('[CREATE REQUEST] Starting travel info form fill');
    
    // Select travel type
    await this.selectTravelType(data.travelType);
    
    // Select booking for
    await this.selectBookingFor(data.bookingFor);
    
    // Select trip type
    await this.selectTripType(data.tripType);
    
    // Set dates
    await this.setTravelDates(data.startDate, data.returnDate);
    
    // Add additional travellers if provided
    if (data.additionalTravellers && data.additionalTravellers.length > 0) {
      for (const traveller of data.additionalTravellers) {
        await this.addTraveller(traveller);
      }
    }
    
    // Fill passport if international
    if (data.travelType === 'I' && data.passportNumber && data.passportExpiry) {
      await this.fillPassportDetails(data.passportNumber, data.passportExpiry);
    }
    
    logger.info('[CREATE REQUEST] Travel info form completed');
  }

  /**
   * Verify we're on Create Request page
   */
  async isOnCreateRequestPage(): Promise<boolean> {
    const url = await this.getCurrentUrl();
    return url.includes('/createRequest') || url.includes('/create');
  }

  /**
   * Get validation error message
   */
  async getErrorMessage(): Promise<string | null> {
    const isVisible = await this.errorMessage.isVisible().catch(() => false);
    if (isVisible) {
      return await this.getText(this.errorMessage);
    }
    return null;
  }

  /**
   * Click Create Itinerary button
   */
  async clickCreateItinerary(): Promise<void> {
    await this.ensureValidBookingForSelected();
    const dateErr = await this.getTravelDateRangeError();
    if (dateErr) {
      throw new Error(`Cannot click Create Itinerary — ${dateErr}`);
    }
    const travellerErr = await this.getTravellerValidationError();
    if (travellerErr) {
      throw new Error(`Cannot click Create Itinerary — ${travellerErr}`);
    }
    await this.continueButton.click();
    await this.page.waitForTimeout(PAUSE.short);
    logger.info('[CREATE REQUEST] Clicked Create Itinerary button');
    // Staging/UAT: "Duplicate Request" / "Duplicate request exists!" → OKAY (do not hang)
    await dismissDuplicateRequestModalIfShown(this.page, T.probeLong);
  }

  /**
   * Get Add Services section heading
   */
  async getAddServicesHeading(): Promise<string | null> {
    const isVisible = await this.addServicesHeading.isVisible({ timeout: T.probeSlow }).catch(() => false);
    if (isVisible) {
      return await this.getText(this.addServicesHeading);
    }
    return null;
  }

  /**
   * Get visible service tiles
   */
  async getVisibleServices(): Promise<Array<{ name: string; title: string; addButton: Locator }>> {
    await this.addServicesSection.waitFor({ state: 'visible', timeout: T.element });
    const tiles = await this.serviceTiles.all();
    const services: Array<{ name: string; title: string; addButton: Locator }> = [];
    
    // Service title mapping (from lobTitles constant)
    const titleToKeyMap: { [key: string]: string } = {
      'flights': 'air',
      'accommodation': 'accommodation',
      'cabs': 'cab',
      'trains': 'rail',
      'buses': 'bus',
      'forex': 'forex',
      'visa': 'visa',
      'insurance': 'insurance'
    };
    
    for (const tile of tiles) {
      const isVisible = await tile.isVisible().catch(() => false);
      if (isVisible) {
        // Get service title from .lobName span
        const titleElement = tile.locator('span.lobName').first();
        const title = await titleElement.textContent().catch(() => null);
        
        if (title) {
          const normalizedTitle = title.trim();
          const serviceKey = titleToKeyMap[normalizedTitle.toLowerCase()] || normalizedTitle.toLowerCase();
          
          // Get Add button - can be span.linkText or button
          const addButton = tile.locator('span.linkText, button').filter({ 
            hasText: /(\+ Add|Edit|Add Another|Close)/i 
          }).first();
          
          services.push({
            name: serviceKey,
            title: normalizedTitle,
            addButton
          });
        }
      }
    }
    
    return services;
  }

  /**
   * Get service by title (Flights, Accommodation, etc.)
   */
  async getServiceByTitle(title: string): Promise<Locator | null> {
    const services = await this.getVisibleServices();
    const service = services.find(s => s.title.toLowerCase() === title.toLowerCase());
    return service ? service.addButton : null;
  }

  /**
   * Click Add button for a service
   */
  async clickAddService(serviceTitle: string): Promise<void> {
    await dismissDuplicateRequestModalIfShown(this.page, T.probe);
    const addButton = await this.getServiceByTitle(serviceTitle);
    if (addButton) {
      await addButton.click();
      await this.page.waitForTimeout(PAUSE.short);
      await dismissDuplicateRequestModalIfShown(this.page, T.probe);
      logger.info(`[CREATE REQUEST] Clicked Add button for ${serviceTitle}`);
    } else {
      throw new Error(`Service "${serviceTitle}" not found or Add button not available`);
    }
  }

  /** AirSection.js PendingSection — save succeeded but funnel redirect did not complete */
  async isFlightSelectionPending(): Promise<boolean> {
    return this.funnel.flightSelectionPending.isVisible({ timeout: T.probe }).catch(() => false);
  }

  /** Re-open flight widget from pending air row (Select Flight CTA) */
  async clickSelectFlight(): Promise<void> {
    const pending = this.funnel.flightSelectionPending;
    await pending.waitFor({ state: 'visible', timeout: T.element });
    await this.funnel.selectFlightCta.click();
    await this.page.locator('.widgetWrap').waitFor({ state: 'visible', timeout: T.element });
    logger.info('[CREATE REQUEST] Clicked Select Flight — widget reopened for listing retry');
  }

  /** HotelSection.js PendingSection — save succeeded but funnel redirect did not complete */
  async isHotelSelectionPending(): Promise<boolean> {
    return this.funnel.hotelSelectionPending.isVisible({ timeout: T.probe }).catch(() => false);
  }

  /** Re-open hotel widget from pending accommodation row (Select Hotel CTA) */
  async clickSelectHotel(): Promise<void> {
    await dismissDuplicateRequestModalIfShown(this.page, T.probe);
    await this.funnel.hotelSelectionPending.waitFor({ state: 'visible', timeout: T.element });
    await this.funnel.selectHotelCta.click();
    await this.page.locator('.widgetField.hotelWidget, .widgetWrap').first().waitFor({
      state: 'visible',
      timeout: T.element,
    });
    await dismissDuplicateRequestModalIfShown(this.page, T.probe);
    logger.info('[CREATE REQUEST] Clicked Select Hotel — widget reopened for listing retry');
  }

  /**
   * Click Create Itinerary → passport (INT) → Add Services.
   * UI-first: passport is handled immediately; ADD_SERVICES may not fire on re-edit (valuesEqual path).
   */
  async clickCreateItineraryAndReachAddServices(timeoutMs = T.page): Promise<void> {
    const addServicesPromise = waitForRequisitionApi(this.page, 'ADD_SERVICES', {
      timeout: Math.min(timeoutMs, T.element),
    }).catch(() => null);

    await this.clickCreateItinerary();
    await dismissDuplicateRequestModalIfShown(this.page, T.probeLong);

    await completeQ2TPassportStepIfShown(this.page);
    await dismissDuplicateRequestModalIfShown(this.page, T.probe);

    const addServicesResponse = await addServicesPromise;
    if (addServicesResponse) {
      logger.info(`[CREATE REQUEST] ADD_SERVICES status: ${addServicesResponse.status()}`);
    } else {
      logger.info('[CREATE REQUEST] ADD_SERVICES not captured (re-edit / cached) — waiting for Add Services UI');
    }

    await this.waitForAddServicesSection(timeoutMs);
  }

  /**
   * For International travel: complete passport step if shown (SAVE AND PROCEED)
   * Based on PassportDetails.js — blocks Add Services until saved
   */
  async completePassportStepIfShown(): Promise<void> {
    await completeQ2TPassportStepIfShown(this.page);
  }

  /**
   * Wait for Add Services section after Create Itinerary (+ passport if international)
   */
  async waitForAddServicesSection(timeoutMs = T.page): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await dismissDuplicateRequestModalIfShown(this.page, 400);

      if (await this.addServicesHeading.isVisible({ timeout: T.probeFast }).catch(() => false)) {
        // Heading can be in DOM while Duplicate Request modal still blocks clicks
        await dismissDuplicateRequestModalIfShown(this.page, T.probe);
        const duplicateStill =
          (await this.page.getByText(/Duplicate request exists!/i).first().isVisible({ timeout: T.probeFast }).catch(() => false));
        if (duplicateStill) {
          await this.page.waitForTimeout(PAUSE.tiny);
          continue;
        }
        logger.info('[CREATE REQUEST] Add Services section visible (no Duplicate Request overlay)');
        return;
      }
      if (await this.funnel.passportHeading.isVisible({ timeout: T.probeFast }).catch(() => false)) {
        await completeQ2TPassportStepIfShown(this.page);
        continue;
      }
      await this.page.waitForTimeout(PAUSE.tiny);
    }

    // Last chance: modal may still be covering Add Services
    await dismissDuplicateRequestModalIfShown(this.page, T.probe);
    if (await this.addServicesHeading.isVisible({ timeout: T.probe }).catch(() => false)) {
      logger.info('[CREATE REQUEST] Add Services section visible after Duplicate Request dismiss');
      return;
    }

    throw new Error(
      `Add Services section not visible within ${timeoutMs}ms — passport / Duplicate Request modal may be blocking`
    );
  }

  /**
   * Verify Add Services section is visible
   */
  async verifyAddServicesSectionVisible(): Promise<boolean> {
    return await this.addServicesSection.isVisible({ timeout: T.probeSlow }).catch(() => false);
  }

  /**
   * After funnel add-to-itinerary: wait for Add Services + Proceed for review (not only funnel icon).
   * Fast path when PROCEED FOR REVIEW already visible — do not block on ADD_SERVICES (lob return).
   */
  async waitForFlightAddedToItinerary(timeoutMs = T.page): Promise<void> {
    if (/\/requestDetails/.test(this.page.url())) {
      logger.info('[CREATE REQUEST] Already on requestDetails — skip flight section wait');
      return;
    }

    await this.page.waitForLoadState('domcontentloaded').catch(() => null);

    const proceedBtn = this.funnel.proceedForReview;
    const addServicesHeading = this.funnel.addServicesHeading;
    const flightSection = this.funnel.funnelFlightSection;
    const flightsBlock = this.funnel.flightRouteHint;

    if (await proceedBtn.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      logger.info(
        '[CREATE REQUEST] Proceed for review already visible — skip ADD_SERVICES wait'
      );
      return;
    }

    // Fire-and-forget: UI may already be ready while API name differs / already completed
    void waitForRequisitionApi(this.page, 'ADD_SERVICES', {
      timeout: Math.min(timeoutMs, T.element),
    });

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await dismissDuplicateRequestModalIfShown(this.page, 400);

      if (/\/requestDetails/.test(this.page.url())) {
        logger.info('[CREATE REQUEST] Navigated to requestDetails — skip flight section wait');
        return;
      }

      const ready =
        (await proceedBtn.isVisible({ timeout: T.probeFast }).catch(() => false)) ||
        (await addServicesHeading.isVisible({ timeout: T.probeFast }).catch(() => false)) ||
        (await flightSection.first().isVisible({ timeout: T.probeFast }).catch(() => false)) ||
        (await flightsBlock.isVisible({ timeout: T.probeFast }).catch(() => false));

      if (ready) {
        logger.info(
          '[CREATE REQUEST] createRequest ready after funnel (Proceed for review / Add Services visible)'
        );
        return;
      }
      await this.page.waitForTimeout(PAUSE.tiny);
    }

    await dismissDuplicateRequestModalIfShown(this.page, T.probe);

    if (await proceedBtn.isVisible({ timeout: T.probe }).catch(() => false)) {
      logger.info('[CREATE REQUEST] Proceed for review visible — continuing');
      return;
    }

    if (/\/createRequest/.test(this.page.url())) {
      throw new Error(
        'createRequest page not ready after funnel return — Proceed for review not visible'
      );
    }
    logger.info(`[CREATE REQUEST] Skipping flight section wait — current URL: ${this.page.url()}`);
  }

  /**
   * After hotel funnel ADD TO ITINERARY: wait for Add Services + Proceed for review
   */
  async waitForHotelAddedToItinerary(timeoutMs = T.page): Promise<void> {
    if (/\/requestDetails/.test(this.page.url())) {
      logger.info('[CREATE REQUEST] Already on requestDetails — skip hotel section wait');
      return;
    }

    await this.page.waitForLoadState('domcontentloaded').catch(() => null);

    await waitForRequisitionApi(this.page, 'ADD_SERVICES', {
      timeout: Math.min(timeoutMs, T.page),
    }).catch(() => null);

    const proceedBtn = this.funnel.proceedForReview;
    const addServicesHeading = this.funnel.addServicesHeading;
    const hotelSection = this.funnel.funnelHotelSection;
    const hotelHint = this.funnel.hotelCityHint;

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await dismissDuplicateRequestModalIfShown(this.page, 400);

      if (/\/requestDetails/.test(this.page.url())) {
        return;
      }

      const ready =
        (await proceedBtn.isVisible({ timeout: T.probeFast }).catch(() => false)) ||
        (await addServicesHeading.isVisible({ timeout: T.probeFast }).catch(() => false)) ||
        (await hotelSection.first().isVisible({ timeout: T.probeFast }).catch(() => false)) ||
        (await hotelHint.isVisible({ timeout: T.probeFast }).catch(() => false));

      if (ready) {
        logger.info('[CREATE REQUEST] createRequest ready after hotel funnel');
        return;
      }
      await this.page.waitForTimeout(PAUSE.short);
    }

    await dismissDuplicateRequestModalIfShown(this.page, T.probe);

    if (await proceedBtn.isVisible({ timeout: T.probe }).catch(() => false)) {
      return;
    }

    if (/\/createRequest/.test(this.page.url())) {
      throw new Error(
        'createRequest page not ready after hotel funnel return — Proceed for review not visible'
      );
    }
  }

  /**
   * Click Proceed for review — loads GET /requisition/reviewForm.
   * Blocking ConfirmationModal (APP_1 approver details, etc.) → fail with clear report error.
   */
  async clickProceedForReview(): Promise<void> {
    await dismissDuplicateRequestModalIfShown(this.page, T.probe);

    if (/\/requestDetails/.test(this.page.url())) {
      logger.info('[CREATE REQUEST] Already on requestDetails — skip proceed for review');
      return;
    }

    const stepCtx = {
      step: 'Proceed for review',
      api: API_ENDPOINTS.REVIEW_FORM,
    };

    const reviewFormPromise = waitForRequisitionApi(this.page, 'REVIEW_FORM', { timeout: T.slow });

    await this.proceedForReviewButton.waitFor({ state: 'visible', timeout: T.page });
    await this.proceedForReviewButton.click();
    logger.info('[CREATE REQUEST] Clicked Proceed for review');

    const confirmBtn = this.funnel.incompleteServicesConfirm;
    if (await confirmBtn.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await confirmBtn.click();
      logger.info('[CREATE REQUEST] Confirmed incomplete-services modal');
    }

    // Watch Oops modal while reviewForm loads (Inspector: .editAlertPop / DISMISS)
    let stopWatch = false;
    const modalWatch = (async () => {
      while (!stopWatch) {
        await assertNoQ2TAppError(this.page, stepCtx);
        await this.page.waitForTimeout(PAUSE.short);
      }
    })();

    let reviewResponse: Awaited<ReturnType<typeof waitForRequisitionApi>> = null;
    try {
      reviewResponse = await Promise.race([
        reviewFormPromise,
        modalWatch.then(() => null),
      ]);
    } finally {
      stopWatch = true;
      await modalWatch.catch((e) => {
        if (e instanceof Error && e.name === 'Q2TAppBlockingError') {
          throw e;
        }
      });
    }

    await assertNoQ2TAppError(this.page, {
      ...stepCtx,
      apiStatus: reviewResponse?.status() ?? null,
    });

    if (!reviewResponse) {
      await waitAndFailOnQ2TAppError(this.page, stepCtx, T.probeLong);
      throw new Error(
        `[Q2T_APP_ERROR] Proceed for review: ${API_ENDPOINTS.REVIEW_FORM} did not respond within 90s. ` +
          `source=Corp-Q2T-CBackend | URL=${this.page.url()}`
      );
    }

    if (reviewResponse.status() >= 400) {
      let bodySnippet = '';
      try {
        bodySnippet = (await reviewResponse.text()).replace(/\s+/g, ' ').slice(0, 200);
      } catch {
        /* ignore */
      }
      throw new Error(
        `[Q2T_APP_ERROR] Proceed for review: reviewForm HTTP ${reviewResponse.status()}. ` +
          `source=Corp-Q2T-CBackend ${API_ENDPOINTS.REVIEW_FORM} | body=${bodySnippet || 'n/a'} | URL=${this.page.url()}`
      );
    }

    expect(reviewResponse.status()).toBe(200);
    await this.funnel.reviewSubmitFormMarker.waitFor({
      state: 'visible',
      timeout: T.page,
    });
    await assertNoQ2TAppError(this.page, { step: 'Review & Submit form loaded' });
    logger.info('[CREATE REQUEST] Review & Submit form loaded');
  }

  /**
   * Review form: dropdowns + ALL empty textboxes (role), not only data-testid=textInput.
   * Staging evidence: "Reason For Duplicate Booking *" is role=textbox — often missing textInput testid.
   */
  async fillReviewSubmitFormIfShown(
    options: {
      travelReason?: string;
      projectCode?: string;
      projectName?: string;
      duplicateBookingReason?: string;
    } = {}
  ): Promise<void> {
    const preferredByIndex: Record<number, string | undefined> = {
      0: options.travelReason,
      1: options.projectCode,
    };

    const boxes = this.funnel.reviewSelectBox;
    const boxCount = await boxes.count();
    for (let i = 0; i < boxCount; i++) {
      const preferred = preferredByIndex[i];
      if (preferred) {
        await this.selectReviewDropdown(i, preferred);
      } else {
        await this.selectReviewDropdownFirstOption(i);
      }
    }

    const defaultText =
      options.projectName ??
      FUNNEL_DOM_HOTEL_SANITY.reviewForm.textFieldValue ??
      FUNNEL_INT_SANITY.reviewForm.textFieldValue;
    const duplicateReason =
      options.duplicateBookingReason ??
      FUNNEL_DOM_HOTEL_SANITY.reviewForm.duplicateBookingReason ??
      FUNNEL_INT_SANITY.reviewForm.duplicateBookingReason;

    const dup = this.funnel.reviewDuplicateBookingReason;
    if (await dup.isVisible({ timeout: T.probe }).catch(() => false)) {
      const cur = ((await dup.inputValue().catch(() => '')) ?? '').trim();
      if (!cur) {
        await dup.fill(duplicateReason);
        logger.info(`[CREATE REQUEST] Filled Reason For Duplicate Booking: ${duplicateReason}`);
      }
    }

    // Role textbox = InputBox / textarea / NestedForm — covers fields without data-testid
    const textboxes = this.funnel.reviewTextboxes;
    const tbCount = await textboxes.count();
    for (let i = 0; i < tbCount; i++) {
      const input = textboxes.nth(i);
      if (!(await input.isVisible({ timeout: T.probe }).catch(() => false))) {
        continue;
      }
      if (await input.isDisabled().catch(() => false)) {
        continue;
      }
      const current = ((await input.inputValue().catch(() => '')) ?? '').trim();
      if (current) {
        continue;
      }
      const label =
        ((await input.getAttribute('aria-label').catch(() => null)) ??
          (await input.getAttribute('placeholder').catch(() => null)) ??
          '') ||
        '';
      // Advance amount optional — leave empty "0" alone if already set; empty → skip numeric optional
      if (/advance amount/i.test(label)) {
        continue;
      }
      const value = /duplicate booking/i.test(label) ? duplicateReason : defaultText;
      await input.fill(value);
      logger.info(`[CREATE REQUEST] Filled textbox #${i} (${label || 'unlabeled'}): ${value}`);
    }

    // Legacy NestedForm path
    const textInputs = this.funnel.reviewTextInput;
    const inputCount = await textInputs.count();
    for (let i = 0; i < inputCount; i++) {
      const input = textInputs.nth(i);
      if (!(await input.isVisible({ timeout: T.probe }).catch(() => false))) {
        continue;
      }
      const current = await input.inputValue().catch(() => '');
      if (!current.trim()) {
        await input.fill(defaultText);
        logger.info(`[CREATE REQUEST] Filled textInput #${i}: ${defaultText}`);
      }
    }
  }

  /** Throw immediately if client validation still shows required errors (do not burn nav timeout). */
  async assertNoReviewFormClientValidationErrors(): Promise<void> {
    const err = this.funnel.reviewFieldRequiredError.first();
    if (!(await err.isVisible({ timeout: T.probe }).catch(() => false))) {
      return;
    }
    const labels: string[] = [];
    const count = await this.funnel.reviewFieldRequiredError.count();
    for (let i = 0; i < Math.min(count, 5); i++) {
      const msg = this.funnel.reviewFieldRequiredError.nth(i);
      const near = msg.locator('xpath=preceding-sibling::*[1] | ../label | ..').first();
      const t = ((await near.innerText().catch(() => '')) ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (t) {
        labels.push(t);
      }
    }
    throw new Error(
      `[REVIEW_FORM_VALIDATION] Required field(s) empty on Review & Submit — ` +
        `automation must fill CB/UI fields before Submit. ` +
        `visible=${labels.join(' | ') || 'This field is required'} | URL=${this.page.url()}`
    );
  }

  private isDropdownUnset(label: string): boolean {
    const t = label.trim();
    if (!t) {
      return true;
    }
    if (/^(select|choose|--)/i.test(t)) {
      return true;
    }
    if (/\*$/.test(t)) {
      return true;
    }
    if (/project code/i.test(t) && !/project code \d/i.test(t)) {
      return true;
    }
    return false;
  }

  private async selectReviewDropdownFirstOption(boxIndex: number): Promise<void> {
    const box = this.funnel.reviewSelectBox.nth(boxIndex);
    if (!(await box.isVisible({ timeout: T.probeLong }).catch(() => false))) {
      return;
    }

    const selected = ((await box.textContent()) ?? '').trim();
    if (!this.isDropdownUnset(selected)) {
      logger.info(`[CREATE REQUEST] Dropdown #${boxIndex} already set: ${selected}`);
      return;
    }

    await box.scrollIntoViewIfNeeded();
    await box.click();

    const firstLi = this.funnel.reviewDropdownOption;
    if (await firstLi.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      const label = ((await firstLi.textContent()) ?? '').trim();
      await firstLi.click();
      logger.info(`[CREATE REQUEST] Selected dropdown #${boxIndex} (first option): ${label}`);
    }
  }

  private async selectReviewDropdown(boxIndex: number, optionText: string): Promise<void> {
    const box = this.funnel.reviewSelectBox.nth(boxIndex);
    if (!(await box.isVisible({ timeout: T.probeLong }).catch(() => false))) {
      return;
    }

    await box.scrollIntoViewIfNeeded();
    await box.click();

    const exactOption = this.page.getByText(optionText, { exact: true }).first();
    if (await exactOption.isVisible({ timeout: T.probeLong }).catch(() => false)) {
      await exactOption.click();
      logger.info(`[CREATE REQUEST] Selected dropdown #${boxIndex}: ${optionText}`);
      return;
    }

    const firstLi = this.funnel.reviewDropdownOption;
    if (await firstLi.isVisible({ timeout: T.probe }).catch(() => false)) {
      const label = ((await firstLi.textContent()) ?? '').trim();
      await firstLi.click();
      logger.info(`[CREATE REQUEST] Selected dropdown #${boxIndex} (fallback): ${label}`);
    }
  }

  /** Accept declaration checkboxes if shown on review form */
  async acceptDeclarationsIfShown(): Promise<void> {
    const checkboxes = this.funnel.declarationCheckbox;
    const count = await checkboxes.count();
    for (let i = 0; i < count; i++) {
      const cb = checkboxes.nth(i);
      if (!(await cb.isChecked())) {
        await cb.check();
      }
    }
    if (count > 0) {
      logger.info(`[CREATE REQUEST] Accepted ${count} declaration checkbox(es)`);
    }
  }

  /**
   * After submit redirect — wait for GET /requisition/requestDetails + UI (RequestDetails.js drops ShimmerLoader).
   */
  async waitForRequestDetailsPageReady(timeoutMs = T.page): Promise<void> {
    await this.page.waitForURL(/\/requestDetails/, { timeout: timeoutMs });

    const tripNo = new URL(this.page.url()).searchParams.get('tripNo');
    const detailsApi = this.page
      .waitForResponse(
        (res) =>
          res.url().includes(API_ENDPOINTS.REQUEST_DETAILS) &&
          res.request().method() === 'GET' &&
          res.status() === 200,
        { timeout: timeoutMs }
      )
      .catch(() => null);

    const shimmer = this.funnel.requestDetailsShimmer;
    const travelCard = this.funnel.requestDetailsTravelCard;
    const serverError = this.funnel.requestDetailsServerError;

    await Promise.race([
      travelCard.waitFor({ state: 'visible', timeout: timeoutMs }),
      shimmer.waitFor({ state: 'hidden', timeout: timeoutMs }).then(() =>
        travelCard.waitFor({ state: 'visible', timeout: T.element })
      ),
    ]).catch(() => null);

    const detailsResponse = await detailsApi;
    if (detailsResponse) {
      try {
        const body = await detailsResponse.json();
        expect(body?.status?.toLowerCase?.()).toBe('success');
        logger.info(`[CREATE REQUEST] requestDetails API OK — trip ${body?.data?.tripNo ?? tripNo ?? '?'}`);
      } catch {
        logger.warn('[CREATE REQUEST] requestDetails API 200 but body parse failed');
      }
    }

    if (await serverError.isVisible({ timeout: T.probeFast }).catch(() => false)) {
      const errText = ((await serverError.textContent()) ?? '').trim().slice(0, 200);
      throw new Error(`requestDetails page error: ${errText || 'ServerError visible'}`);
    }

    if (!(await travelCard.isVisible({ timeout: T.probeLong }).catch(() => false))) {
      throw new Error(
        `requestDetails UI not ready — TravelInfoCard missing (tripNo=${tripNo ?? 'unknown'})`
      );
    }

    logger.info(`[CREATE REQUEST] requestDetails page ready — trip ${tripNo ?? '?'}`);
  }

  /**
   * Submit request — POST /requisition/submit, redirects to requestDetails.
   * Fail-fast on client validation (no 120s waitForURL when submit never fires).
   * HARD BLOCK on production (live booking / money loss).
   */
  async submitRequestAndWaitForConfirmation(timeoutMs = T.slow): Promise<void> {
    // Layer 2: hard fail before any Submit UI / form fill on production
    assertProductionSubmitBlocked('Submit Request', this.page.url());
    // Layer 3: abort POST /requisition/submit even if click somehow happens
    await installProdSubmitNetworkGuard(this.page);

    if (/\/requestDetails/.test(this.page.url())) {
      logger.info('[CREATE REQUEST] Already on requestDetails — skip submit');
      await this.waitForRequestDetailsPageReady(timeoutMs);
      return;
    }

    await this.acceptDeclarationsIfShown();
    await this.fillReviewSubmitFormIfShown();
    // Second pass: duplicate/required fields often render after first paint
    await this.fillReviewSubmitFormIfShown();
    await this.assertNoReviewFormClientValidationErrors();

    // Re-check immediately before click (ENV/host cannot change mid-step, but belt)
    assertProductionSubmitBlocked('Submit Request', this.page.url());

    const submitBtn = this.funnel.submitRequest;
    await submitBtn.waitFor({ state: 'visible', timeout: T.page });

    const submitPromise = waitForRequisitionApi(this.page, 'SUBMIT_REQUEST', {
      timeout: timeoutMs,
    });
    const detailsNav = this.page.waitForURL(/\/requestDetails/, { timeout: timeoutMs });

    await submitBtn.click();
    logger.info('[CREATE REQUEST] Clicked Submit Request');

    // Fail-fast window: client validation shows errors and blocks API (~instant, not shimmer)
    for (let i = 0; i < 15; i++) {
      if (/\/requestDetails/.test(this.page.url())) {
        await detailsNav.catch(() => null);
        await this.waitForRequestDetailsPageReady(timeoutMs);
        logger.info(`[CREATE REQUEST] Request submitted — on details page: ${this.page.url()}`);
        return;
      }
      if (await this.funnel.reviewFieldRequiredError.first().isVisible({ timeout: T.probeFast }).catch(() => false)) {
        // Try one recovery fill then re-assert
        await this.fillReviewSubmitFormIfShown();
        await this.assertNoReviewFormClientValidationErrors();
        await submitBtn.click();
        logger.info('[CREATE REQUEST] Re-clicked Submit after filling remaining required fields');
        break;
      }
      await this.page.waitForTimeout(PAUSE.tiny);
    }

    let stopWatch = false;
    const modalWatch = (async () => {
      while (!stopWatch) {
        await assertNoQ2TAppError(this.page, {
          step: 'Submit Request',
          api: API_ENDPOINTS.SUBMIT_REQUEST,
        });
        // Validation without API = automation miss — fail in <5s not 120s
        if (await this.funnel.reviewFieldRequiredError.first().isVisible({ timeout: T.probeFast }).catch(() => false)) {
          throw new Error(
            `[REVIEW_FORM_VALIDATION] Submit blocked by client validation (This field is required). ` +
              `No /requisition/submit call. URL=${this.page.url()}`
          );
        }
        await this.page.waitForTimeout(PAUSE.short);
      }
    })();

    let submitResponse: Awaited<ReturnType<typeof waitForRequisitionApi>> = null;
    try {
      submitResponse = await Promise.race([
        submitPromise,
        modalWatch.then(() => null),
      ]);
    } finally {
      stopWatch = true;
      await modalWatch.catch((e) => {
        if (
          e instanceof Error &&
          (e.name === 'Q2TAppBlockingError' || e.message.includes('[REVIEW_FORM_VALIDATION]'))
        ) {
          throw e;
        }
      });
    }

    await assertNoQ2TAppError(this.page, {
      step: 'Submit Request',
      api: API_ENDPOINTS.SUBMIT_REQUEST,
      apiStatus: submitResponse?.status() ?? null,
    });

    if (!submitResponse) {
      if (await this.funnel.reviewFieldRequiredError.first().isVisible({ timeout: T.probeFast }).catch(() => false)) {
        throw new Error(
          `[REVIEW_FORM_VALIDATION] Submit Request never called API — required field(s) empty. URL=${this.page.url()}`
        );
      }
      await waitAndFailOnQ2TAppError(this.page, {
        step: 'Submit Request',
        api: API_ENDPOINTS.SUBMIT_REQUEST,
      }, 3000);
      throw new Error(
        `[Q2T_APP_ERROR] Submit Request: ${API_ENDPOINTS.SUBMIT_REQUEST} did not respond. URL=${this.page.url()}`
      );
    }

    if (submitResponse.status() >= 400) {
      let bodySnippet = '';
      try {
        bodySnippet = (await submitResponse.text()).replace(/\s+/g, ' ').slice(0, 200);
      } catch {
        /* ignore */
      }
      throw new Error(
        `[Q2T_APP_ERROR] Submit Request HTTP ${submitResponse.status()}. ` +
          `source=Corp-Q2T-CBackend | body=${bodySnippet || 'n/a'} | URL=${this.page.url()}`
      );
    }

    expect(submitResponse.status()).toBe(200);
    const body = await submitResponse.json();
    expect(body.status?.toLowerCase()).toBe('success');

    await detailsNav;
    await this.waitForRequestDetailsPageReady(timeoutMs);
    logger.info(`[CREATE REQUEST] Request submitted — on details page: ${this.page.url()}`);
  }
}

