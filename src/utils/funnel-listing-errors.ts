/**
 * @deprecated Prefer funnel-page-break.ts — re-exports for existing imports.
 * B2B listing fatal UI is now funnel-wide page-break detection (listing/details/review).
 */

export {
  assertNoListingFatalError,
  waitForListingReadyOrFailFatal,
  isListingFatalErrorVisible,
  readListingFatalErrorDetail,
  listingPageCannotBeLoaded,
  listingTechnicalProblem,
  listingErrorCodeText,
  listingGoBackButton,
  assertNoFunnelPageBreak,
  waitForReadyOrFailPageBreak,
  FunnelPageBreakError,
  FunnelApiFailureTracker,
} from './funnel-page-break';
