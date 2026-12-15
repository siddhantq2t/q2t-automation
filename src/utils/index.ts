/**
 * Central export file for all utility functions
 * This file re-exports all utility functions from their respective modules
 * Similar to helpers/index.ts pattern from hotels automation branch
 */

// Date helpers
export {
  formatDateForCalendar,
  calculateBookingDates,
  selectCalendarDates,
  getFutureDate,
  getPastDate,
} from './date-helpers';

// Modal/Popup handlers
export {
  handleGenericPopup,
  handleConfirmRoomPopup,
  handleConfirmationDialog,
  dismissDuplicateRequestModalIfShown,
  closeModal,
} from './modal-handlers';

// Navigation helpers
export {
  navigateToServiceSearch,
  navigateToHotelDetailPage,
  navigateToHotelDetailReviewSection,
  navigateToHotelReviewPage,
} from './navigation-helpers';

// Auth state utilities
export {
  isStorageStateValid,
  createStorageState,
  ensureStorageState,
} from './auth-state';

// Test data factory
export { TestDataFactory } from './test-data-factory';

// Performance tracker
export { PerformanceTracker } from './performance-tracker';

// API contract validator
export { APIContractValidator } from './api-contract-validator';

// Failure analyzer
export {
  analyzeFailure,
  analyzeFailurePatterns,
  loadAndAnalyzeFailures,
  saveFailureAnalysis,
} from './failure-analyzer';

// Logger (default export)
export { default as logger } from './logger';


