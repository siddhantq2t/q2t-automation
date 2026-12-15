/**
 * Database Model Types
 * TypeScript interfaces for Oracle database tables
 */

/**
 * CORP_EMP_LOGIN table structure
 */
export interface CorpEmpLogin {
  USER_ID: string;
  SIG_LOGIN_ID: string;
  SIG_PASSWORD: string | null;
  CORP_ID: string;
  SIG_EMAIL_ID: string | null;
}

/**
 * CORP_EMP_INDIVIDUAL_PROFILE table structure
 */
export interface CorpEmpIndividualProfile {
  USER_ID: string;
  FIRST_NAME: string | null;
  LAST_NAME: string | null;
  MIDDLE_NAME: string | null;
  // Add other profile fields as needed
}

/**
 * Combined user data from JOIN query
 */
export interface UserData {
  USER_ID: string;
  SIG_LOGIN_ID: string;
  SIG_PASSWORD: string | null;
  CORP_ID: string;
  SIG_EMAIL_ID: string | null;
  FIRST_NAME: string | null;
  LAST_NAME: string | null;
  MIDDLE_NAME: string | null;
}

/**
 * Search result type
 */
export interface UserSearchResult {
  found: boolean;
  singleMatch?: boolean;
  results: UserData[];
  searchType?: string;
}

/**
 * Query options
 */
export interface QueryOptions {
  corpId?: string;
  limit?: number;
  offset?: number;
}

