/**
 * Oracle Database Configuration
 * Read-only access enforced at application level
 * 
 * IMPORTANT: This configuration is for READ-ONLY access only.
 * All write operations (INSERT, UPDATE, DELETE, etc.) are blocked.
 */

import oracledb from 'oracledb';

/**
 * Database connection configuration
 * Uses the same credentials as LoginCredsFetcher
 */
export const DB_CONFIG = {
  user: 'Q2T_QA',
  password: 'q2tdev2018',
  connectString: '(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=192.168.110.205)(PORT=1521))(CONNECT_DATA=(SID=ORCLLOCAL)))'
};

/**
 * Read-only enforcement - blocked SQL keywords
 * Any query containing these keywords will be rejected
 */
export const BLOCKED_KEYWORDS = [
  'INSERT',
  'UPDATE',
  'DELETE',
  'DROP',
  'CREATE',
  'ALTER',
  'TRUNCATE',
  'MERGE',
  'GRANT',
  'REVOKE',
  'COMMIT',
  'ROLLBACK',
  'EXEC',
  'EXECUTE',
  'CALL'
];

/**
 * Validate query is read-only
 * Throws error if query contains blocked keywords or is not a SELECT statement
 * 
 * @param query - SQL query string to validate
 * @throws Error if query is not read-only
 */
export function validateQuery(query: string): void {
  const queryUpper = query.trim().toUpperCase();
  
  // Check for blocked keywords
  for (const keyword of BLOCKED_KEYWORDS) {
    if (queryUpper.includes(keyword)) {
      throw new Error(`READ ONLY MODE: ${keyword} operation not allowed`);
    }
  }
  
  // Ensure query starts with SELECT
  if (!queryUpper.startsWith('SELECT')) {
    throw new Error('READ ONLY MODE: Only SELECT queries allowed');
  }
}

/**
 * Initialize Oracle DB settings
 * Sets output format and auto-commit behavior
 */
export function initializeOracleSettings(): void {
  oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;
  oracledb.autoCommit = false; // Read-only mode - no commits needed
}

// Initialize settings when module is loaded
initializeOracleSettings();

