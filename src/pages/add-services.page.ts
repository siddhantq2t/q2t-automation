/**
 * Add Services Page Object (Create Itinerary)
 * Based on Corp-Q2T-UI CreateItinerary container
 * File: src/client/desktop/containers/CreateItinerary/CreateItinerary.js
 */

import { Page, Locator } from '@playwright/test';
import { BasePage } from './base.page';
import { ROUTES } from '../config/constants';
import logger from '../utils/logger';
import { assertProductionSubmitBlocked } from '../utils/prod-submit-guard';

export class AddServicesPage extends BasePage {
  // LOB Service Cards
  private readonly flightCard: Locator;
  private readonly hotelCard: Locator;
  private readonly cabCard: Locator;
  private readonly trainCard: Locator;
  private readonly busCard: Locator;
  private readonly visaCard: Locator;
  private readonly forexCard: Locator;
  private readonly insuranceCard: Locator;
  
  // Flight Search Fields
  private readonly flightFromInput: Locator;
  private readonly flightToInput: Locator;
  private readonly flightDateInput: Locator;
  private readonly flightClassDropdown: Locator;
  
  // Hotel Search Fields
  private readonly hotelCityInput: Locator;
  private readonly hotelCheckInInput: Locator;
  private readonly hotelCheckOutInput: Locator;
  private readonly hotelRoomsInput: Locator;
  
  // Cab Search Fields
  private readonly cabPickupInput: Locator;
  private readonly cabDropInput: Locator;
  private readonly cabDateInput: Locator;
  private readonly cabTimeInput: Locator;
  
  // Action Buttons
  private readonly submitButton: Locator;
  private readonly saveButton: Locator;
  private readonly backButton: Locator;
  
  // Validation
  private readonly errorMessage: Locator;
  private readonly successMessage: Locator;

  constructor(page: Page) {
    super(page);

    // LOB Cards - using flexible locators
    this.flightCard = page.locator('[data-lob="air"], [class*="flight"], text=Flight').first();
    this.hotelCard = page.locator('[data-lob="accommodation"], [class*="hotel"], text=Hotel').first();
    this.cabCard = page.locator('[data-lob="cab"], [class*="cab"], text=Cab').first();
    this.trainCard = page.locator('[data-lob="rail"], [class*="train"], text=Train').first();
    this.busCard = page.locator('[data-lob="bus"], [class*="bus"], text=Bus').first();
    this.visaCard = page.locator('[data-lob="visa"], [class*="visa"], text=Visa').first();
    this.forexCard = page.locator('[data-lob="forex"], [class*="forex"], text=Forex').first();
    this.insuranceCard = page.locator('[data-lob="insurance"], [class*="insurance"], text=Insurance').first();
    
    // Flight Fields
    this.flightFromInput = page.locator('input[name="from"], input[placeholder*="From"]').first();
    this.flightToInput = page.locator('input[name="to"], input[placeholder*="To"]').first();
    this.flightDateInput = page.locator('input[name="departureDate"], input[placeholder*="Departure"]').first();
    this.flightClassDropdown = page.locator('select[name="class"], [name="travelClass"]').first();
    
    // Hotel Fields
    this.hotelCityInput = page.locator('input[name="city"], input[placeholder*="City"]').first();
    this.hotelCheckInInput = page.locator('input[name="checkIn"], input[placeholder*="Check"]').first();
    this.hotelCheckOutInput = page.locator('input[name="checkOut"], input[placeholder*="Check Out"]').first();
    this.hotelRoomsInput = page.locator('input[name="rooms"], select[name="rooms"]').first();
    
    // Cab Fields
    this.cabPickupInput = page.locator('input[name="pickup"], input[placeholder*="Pickup"]').first();
    this.cabDropInput = page.locator('input[name="drop"], input[placeholder*="Drop"]').first();
    this.cabDateInput = page.locator('input[name="cabDate"], input[name="pickupDate"]').first();
    this.cabTimeInput = page.locator('input[name="cabTime"], select[name="pickupTime"]').first();
    
    // Buttons
    this.submitButton = page.locator('button:has-text("Submit"), button:has-text("Send for Approval")');
    this.saveButton = page.locator('button:has-text("Save"), button:has-text("Save Draft")');
    this.backButton = page.locator('button:has-text("Back"), button:has-text("Previous")');
    
    // Messages
    this.errorMessage = page.locator('[class*="error"], [class*="Error"]').first();
    this.successMessage = page.locator('[class*="success"], [class*="Success"]').first();
  }

  /**
   * Navigate to Add Services page
   */
  async navigate(): Promise<void> {
    await this.goto(ROUTES.CREATE_ITINERARY);
    await this.waitForPageLoad();
    logger.info('[ADD SERVICES] Navigated to add services page');
  }

  /**
   * Select a LOB service
   */
  async selectService(lobType: string): Promise<void> {
    let serviceCard: Locator;
    
    switch (lobType.toLowerCase()) {
      case 'flight':
      case 'air':
        serviceCard = this.flightCard;
        break;
      case 'hotel':
      case 'accommodation':
        serviceCard = this.hotelCard;
        break;
      case 'cab':
        serviceCard = this.cabCard;
        break;
      case 'train':
      case 'rail':
        serviceCard = this.trainCard;
        break;
      case 'bus':
        serviceCard = this.busCard;
        break;
      case 'visa':
        serviceCard = this.visaCard;
        break;
      case 'forex':
        serviceCard = this.forexCard;
        break;
      case 'insurance':
        serviceCard = this.insuranceCard;
        break;
      default:
        throw new Error(`Unknown LOB service: ${lobType}`);
    }
    
    await serviceCard.click();
    logger.info(`[ADD SERVICES] Selected ${lobType} service`);
    await this.page.waitForTimeout(500);
  }

  /**
   * Fill Flight Search Details
   */
  async fillFlightDetails(data: {
    from: string;
    to: string;
    date: string;
    class?: string;
  }): Promise<void> {
    await this.flightFromInput.fill(data.from);
    await this.page.waitForTimeout(500);
    
    // Select first autocomplete option
    await this.page.keyboard.press('ArrowDown');
    await this.page.keyboard.press('Enter');
    
    await this.flightToInput.fill(data.to);
    await this.page.waitForTimeout(500);
    await this.page.keyboard.press('ArrowDown');
    await this.page.keyboard.press('Enter');
    
    await this.flightDateInput.fill(data.date);
    
    if (data.class) {
      await this.flightClassDropdown.selectOption(data.class);
    }
    
    logger.info(`[ADD SERVICES] Filled flight details: ${data.from} -> ${data.to}`);
  }

  /**
   * Fill Hotel Search Details
   */
  async fillHotelDetails(data: {
    city: string;
    checkIn: string;
    checkOut: string;
    rooms?: number;
  }): Promise<void> {
    await this.hotelCityInput.fill(data.city);
    await this.page.waitForTimeout(500);
    await this.page.keyboard.press('ArrowDown');
    await this.page.keyboard.press('Enter');
    
    await this.hotelCheckInInput.fill(data.checkIn);
    await this.hotelCheckOutInput.fill(data.checkOut);
    
    if (data.rooms) {
      await this.hotelRoomsInput.fill(data.rooms.toString());
    }
    
    logger.info(`[ADD SERVICES] Filled hotel details: ${data.city}`);
  }

  /**
   * Fill Cab Details
   */
  async fillCabDetails(data: {
    pickup: string;
    drop: string;
    date: string;
    time?: string;
  }): Promise<void> {
    await this.cabPickupInput.fill(data.pickup);
    await this.cabDropInput.fill(data.drop);
    await this.cabDateInput.fill(data.date);
    
    if (data.time) {
      await this.cabTimeInput.fill(data.time);
    }
    
    logger.info(`[ADD SERVICES] Filled cab details: ${data.pickup} -> ${data.drop}`);
  }

  /**
   * Submit Request for Approval
   * HARD BLOCK on production (live booking / money loss).
   */
  async submitRequest(): Promise<void> {
    assertProductionSubmitBlocked('Submit for Approval', this.page.url());
    await this.submitButton.click();
    logger.info('[ADD SERVICES] Clicked Submit for Approval');
    await this.page.waitForTimeout(2000);
  }

  /**
   * Save as Draft
   */
  async saveDraft(): Promise<void> {
    await this.saveButton.click();
    logger.info('[ADD SERVICES] Saved as draft');
    await this.page.waitForTimeout(1000);
  }

  /**
   * Go Back to Travel Info
   */
  async goBack(): Promise<void> {
    await this.backButton.click();
    logger.info('[ADD SERVICES] Navigated back');
  }

  /**
   * Verify we're on Add Services page
   */
  async isOnAddServicesPage(): Promise<boolean> {
    const url = await this.getCurrentUrl();
    return url.includes('/createItinerary') || url.includes('/addServices');
  }

  /**
   * Get Success Message
   */
  async getSuccessMessage(): Promise<string | null> {
    const isVisible = await this.successMessage.isVisible().catch(() => false);
    if (isVisible) {
      return await this.getText(this.successMessage);
    }
    return null;
  }

  /**
   * Get Error Message
   */
  async getErrorMessage(): Promise<string | null> {
    const isVisible = await this.errorMessage.isVisible().catch(() => false);
    if (isVisible) {
      return await this.getText(this.errorMessage);
    }
    return null;
  }

  /**
   * Check if LOB service is available
   */
  async isServiceAvailable(lobType: string): Promise<boolean> {
    let serviceCard: Locator;
    
    switch (lobType.toLowerCase()) {
      case 'flight':
        serviceCard = this.flightCard;
        break;
      case 'hotel':
        serviceCard = this.hotelCard;
        break;
      case 'cab':
        serviceCard = this.cabCard;
        break;
      default:
        return false;
    }
    
    return await serviceCard.isVisible().catch(() => false);
  }
}

