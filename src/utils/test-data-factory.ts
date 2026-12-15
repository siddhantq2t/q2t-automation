/**
 * Test Data Factory
 * Generates realistic test data for Q2T automation
 * Supports: Travel data, user data, requisition data
 */

import { faker } from '@faker-js/faker';
import { TRAVEL_TYPES, BOOKING_FOR, TRIP_TYPES } from '../config/constants';

export class TestDataFactory {
  /**
   * Generate future date
   */
  static getFutureDate(daysFromNow: number = 7): string {
    const date = new Date();
    date.setDate(date.getDate() + daysFromNow);
    return date.toISOString().split('T')[0];
  }

  /**
   * Generate past date
   */
  static getPastDate(daysAgo: number = 7): string {
    const date = new Date();
    date.setDate(date.getDate() - daysAgo);
    return date.toISOString().split('T')[0];
  }

  /**
   * Generate random travel dates
   */
  static generateTravelDates(roundTrip: boolean = false) {
    const startDate = this.getFutureDate(faker.number.int({ min: 7, max: 30 }));
    
    if (roundTrip) {
      const returnDate = this.getFutureDate(
        faker.number.int({ min: 10, max: 40 })
      );
      return { startDate, returnDate };
    }
    
    return { startDate };
  }

  /**
   * Generate Indian city pairs for travel
   */
  static generateCityPair() {
    const indianCities = [
      { code: 'DEL', name: 'Delhi' },
      { code: 'BOM', name: 'Mumbai' },
      { code: 'BLR', name: 'Bangalore' },
      { code: 'HYD', name: 'Hyderabad' },
      { code: 'MAA', name: 'Chennai' },
      { code: 'CCU', name: 'Kolkata' },
      { code: 'PNQ', name: 'Pune' },
      { code: 'AMD', name: 'Ahmedabad' },
    ];
    
    const from = faker.helpers.arrayElement(indianCities);
    let to = faker.helpers.arrayElement(indianCities);
    
    // Ensure from and to are different
    while (to.code === from.code) {
      to = faker.helpers.arrayElement(indianCities);
    }
    
    return { from, to };
  }

  /**
   * Generate international city pairs
   */
  static generateInternationalCityPair() {
    const internationalCities = [
      { code: 'DXB', name: 'Dubai' },
      { code: 'SIN', name: 'Singapore' },
      { code: 'LHR', name: 'London' },
      { code: 'JFK', name: 'New York' },
      { code: 'SFO', name: 'San Francisco' },
      { code: 'SYD', name: 'Sydney' },
    ];
    
    const from = { code: 'DEL', name: 'Delhi' };
    const to = faker.helpers.arrayElement(internationalCities);
    
    return { from, to };
  }

  /**
   * Generate traveller data
   */
  static generateTraveller() {
    const firstName = faker.person.firstName();
    const lastName = faker.person.lastName();
    
    return {
      userId: faker.string.alphanumeric(10),
      fullName: `${firstName} ${lastName}`,
      firstName,
      lastName,
      emailId: faker.internet.email({ firstName, lastName }),
      mobileNumber: `+91${faker.string.numeric(10)}`,
      designation: faker.person.jobTitle(),
      department: faker.person.jobArea(),
    };
  }

  /**
   * Generate passport data
   */
  static generatePassportData() {
    const issueDate = this.getPastDate(365 * 2); // 2 years ago
    const expiryDate = this.getFutureDate(365 * 8); // 8 years from now
    
    return {
      passportNumber: `M${faker.string.numeric(7)}`,
      issueDate,
      expiryDate,
      placeOfIssue: faker.location.city(),
      nationality: 'Indian',
    };
  }

  /**
   * Generate complete requisition data
   */
  static generateRequisitionData(options: {
    travelType?: 'D' | 'I';
    tripType?: 'O' | 'R' | 'M';
    includeFlight?: boolean;
    includeHotel?: boolean;
    includeCab?: boolean;
  } = {}) {
    const {
      travelType = TRAVEL_TYPES.DOMESTIC,
      tripType = TRIP_TYPES.ONE_WAY,
      includeFlight = true,
      includeHotel = false,
      includeCab = false,
    } = options;

    const isInternational = travelType === TRAVEL_TYPES.INTERNATIONAL;
    const isRoundTrip = tripType === TRIP_TYPES.ROUND_TRIP;
    
    const cityPair = isInternational 
      ? this.generateInternationalCityPair()
      : this.generateCityPair();
    
    const dates = this.generateTravelDates(isRoundTrip);
    const traveller = this.generateTraveller();
    
    const requisitionData: any = {
      travelerInformation: {
        travelType,
        bookingFor: BOOKING_FOR.MYSELF,
        tripType,
        travellers: [traveller],
        dateRange: dates,
      },
      lob: {},
    };

    // Add passport for international travel
    if (isInternational) {
      requisitionData.travelerInformation.passportData = this.generatePassportData();
    }

    // Add Flight LOB
    if (includeFlight) {
      requisitionData.lob.air = {
        searchData: {
          from: cityPair.from.code,
          to: cityPair.to.code,
          departureDate: dates.startDate,
          ...(isRoundTrip && { returnDate: dates.returnDate }),
          class: faker.helpers.arrayElement(['Economy', 'Business', 'First']),
        },
        selected: true,
      };
    }

    // Add Hotel LOB
    if (includeHotel) {
      const checkIn = dates.startDate;
      const checkOutDate = new Date(checkIn);
      checkOutDate.setDate(checkOutDate.getDate() + faker.number.int({ min: 1, max: 5 }));
      const checkOut = checkOutDate.toISOString().split('T')[0];
      
      requisitionData.lob.accommodation = {
        searchData: {
          city: cityPair.to.name,
          checkIn,
          checkOut,
          rooms: faker.number.int({ min: 1, max: 2 }),
          guests: faker.number.int({ min: 1, max: 4 }),
        },
        selected: true,
      };
    }

    // Add Cab LOB
    if (includeCab) {
      requisitionData.lob.cab = {
        searchData: {
          pickupLocation: faker.location.streetAddress(),
          dropLocation: faker.location.streetAddress(),
          pickupDate: dates.startDate,
          pickupTime: '10:00',
          cabType: faker.helpers.arrayElement(['Sedan', 'SUV', 'Hatchback']),
        },
        selected: true,
      };
    }

    return requisitionData;
  }

  /**
   * Generate login credentials
   */
  static generateLoginCredentials() {
    return {
      username: faker.internet.userName(),
      email: faker.internet.email(),
      password: faker.internet.password({ length: 12 }),
    };
  }

  /**
   * Generate invalid data for negative testing
   */
  static generateInvalidData(type: 'email' | 'password' | 'date' | 'city') {
    switch (type) {
      case 'email':
        return faker.lorem.word(); // Invalid email
      case 'password':
        return faker.string.alphanumeric(3); // Too short
      case 'date':
        return this.getPastDate(1); // Past date
      case 'city':
        return faker.string.alphanumeric(2); // Too short city code
      default:
        return '';
    }
  }

  /**
   * Generate bulk test data
   */
  static generateBulkRequisitions(count: number, options: any = {}) {
    return Array.from({ length: count }, () => 
      this.generateRequisitionData(options)
    );
  }

  /**
   * Generate realistic Indian names
   */
  static generateIndianName() {
    const indianFirstNames = [
      'Amit', 'Priya', 'Rahul', 'Sneha', 'Vikram', 'Anjali', 
      'Arjun', 'Divya', 'Karan', 'Neha', 'Rohan', 'Pooja',
      'Siddh', 'Riya', 'Aditya', 'Kavya'
    ];
    
    const indianLastNames = [
      'Sharma', 'Kumar', 'Singh', 'Patel', 'Gupta', 'Reddy',
      'Mehta', 'Verma', 'Joshi', 'Iyer', 'Nair', 'Kapoor'
    ];
    
    const firstName = faker.helpers.arrayElement(indianFirstNames);
    const lastName = faker.helpers.arrayElement(indianLastNames);
    
    return {
      firstName,
      lastName,
      fullName: `${firstName} ${lastName}`,
    };
  }
}

