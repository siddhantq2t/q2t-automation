/**
 * Database Helper Utility
 * Provides read-only database access for test validation
 * 
 * IMPORTANT: All operations are READ-ONLY. No modifications allowed.
 */

import oracledb from 'oracledb';
import { DB_CONFIG, validateQuery } from '../config/db.config';
import { UserData, UserSearchResult, QueryOptions } from '../models/db.models';
import logger from './logger';

/**
 * Database Helper Class
 * Provides methods to query user data for test validation
 */
export class DBHelper {
  private static connection: oracledb.Connection | null = null;

  /**
   * Get database connection (singleton pattern)
   * Reuses existing connection if available
   */
  private static async getConnection(): Promise<oracledb.Connection> {
    if (!this.connection) {
      try {
        this.connection = await oracledb.getConnection(DB_CONFIG);
        logger.info('Database connection established');
      } catch (error) {
        logger.error(`Failed to connect to database: ${error}`);
        throw error;
      }
    }
    return this.connection;
  }

  /**
   * Close database connection
   */
  static async closeConnection(): Promise<void> {
    if (this.connection) {
      try {
        await this.connection.close();
        this.connection = null;
        logger.info('Database connection closed');
      } catch (error) {
        logger.error(`Error closing database connection: ${error}`);
      }
    }
  }

  /**
   * Execute a read-only SELECT query
   * 
   * @param query - SQL SELECT query
   * @param bindParams - Query parameters
   * @returns Query result rows
   */
  private static async executeQuery<T>(
    query: string,
    bindParams: Record<string, any> = {}
  ): Promise<T[]> {
    // Validate query is read-only
    validateQuery(query);

    const connection = await this.getConnection();
    
    try {
      const result = await connection.execute<T>(query, bindParams);
      return result.rows || [];
    } catch (error) {
      logger.error(`Database query error: ${error}`);
      throw error;
    }
  }

  /**
   * Fetch user credentials by USER_ID
   * 
   * @param userId - User ID (e.g., "Q2T01304955")
   * @returns User data or null if not found
   */
  static async getUserByUserId(userId: string): Promise<UserData | null> {
    const query = `
      SELECT DISTINCT
        l.USER_ID,
        l.SIG_LOGIN_ID,
        l.SIG_PASSWORD,
        l.CORP_ID,
        l.SIG_EMAIL_ID,
        p.FIRST_NAME,
        p.LAST_NAME,
        p.MIDDLE_NAME
      FROM CORP_EMP_LOGIN l
      LEFT JOIN CORP_EMP_INDIVIDUAL_PROFILE p ON l.USER_ID = p.USER_ID
      WHERE UPPER(l.USER_ID) = :userId
    `;

    const results = await this.executeQuery<UserData>(query, {
      userId: userId.toUpperCase()
    });

    return results.length > 0 ? results[0] : null;
  }

  /**
   * Fetch user credentials by SIG_LOGIN_ID
   * 
   * @param sigLoginId - Login ID (e.g., "MMTHARSHIT_APP")
   * @returns User data or null if not found
   */
  static async getUserBySigLoginId(sigLoginId: string): Promise<UserData | null> {
    const query = `
      SELECT DISTINCT
        l.USER_ID,
        l.SIG_LOGIN_ID,
        l.SIG_PASSWORD,
        l.CORP_ID,
        l.SIG_EMAIL_ID,
        p.FIRST_NAME,
        p.LAST_NAME,
        p.MIDDLE_NAME
      FROM CORP_EMP_LOGIN l
      LEFT JOIN CORP_EMP_INDIVIDUAL_PROFILE p ON l.USER_ID = p.USER_ID
      WHERE UPPER(l.SIG_LOGIN_ID) = :sigLoginId
    `;

    const results = await this.executeQuery<UserData>(query, {
      sigLoginId: sigLoginId.toUpperCase()
    });

    return results.length > 0 ? results[0] : null;
  }

  /**
   * Search users by email
   * 
   * @param email - Email address (partial or full)
   * @param options - Query options (corpId, limit, offset)
   * @returns Search results
   */
  static async searchUsersByEmail(
    email: string,
    options: QueryOptions = {}
  ): Promise<UserSearchResult> {
    const { corpId, limit = 100 } = options;
    
    let query = `
      SELECT DISTINCT
        l.USER_ID,
        l.SIG_LOGIN_ID,
        l.SIG_PASSWORD,
        l.CORP_ID,
        l.SIG_EMAIL_ID,
        p.FIRST_NAME,
        p.LAST_NAME,
        p.MIDDLE_NAME
      FROM CORP_EMP_LOGIN l
      LEFT JOIN CORP_EMP_INDIVIDUAL_PROFILE p ON l.USER_ID = p.USER_ID
      WHERE UPPER(l.SIG_EMAIL_ID) LIKE :email
    `;

    const bindParams: Record<string, any> = {
      email: `%${email.toUpperCase()}%`
    };

    if (corpId) {
      query += ' AND UPPER(l.CORP_ID) = :corpId';
      bindParams.corpId = corpId.toUpperCase();
    }

    query += ` ORDER BY p.FIRST_NAME, p.LAST_NAME`;
    
    if (limit) {
      query += ` FETCH FIRST ${limit} ROWS ONLY`;
    }

    const results = await this.executeQuery<UserData>(query, bindParams);

    return {
      found: results.length > 0,
      singleMatch: results.length === 1,
      results,
      searchType: 'EMAIL'
    };
  }

  /**
   * Search users by name
   * 
   * @param firstName - First name (partial or full)
   * @param lastName - Last name (optional, partial or full)
   * @param options - Query options (corpId, limit, offset)
   * @returns Search results
   */
  static async searchUsersByName(
    firstName: string,
    lastName?: string,
    options: QueryOptions = {}
  ): Promise<UserSearchResult> {
    const { corpId, limit = 100 } = options;
    
    let query = `
      SELECT DISTINCT
        l.USER_ID,
        l.SIG_LOGIN_ID,
        l.SIG_PASSWORD,
        l.CORP_ID,
        l.SIG_EMAIL_ID,
        p.FIRST_NAME,
        p.LAST_NAME,
        p.MIDDLE_NAME
      FROM CORP_EMP_LOGIN l
      INNER JOIN CORP_EMP_INDIVIDUAL_PROFILE p ON l.USER_ID = p.USER_ID
      WHERE UPPER(p.FIRST_NAME) LIKE :firstName
    `;

    const bindParams: Record<string, any> = {
      firstName: `%${firstName.toUpperCase()}%`
    };

    if (lastName) {
      query += ' AND UPPER(p.LAST_NAME) LIKE :lastName';
      bindParams.lastName = `%${lastName.toUpperCase()}%`;
    }

    if (corpId) {
      query += ' AND UPPER(l.CORP_ID) = :corpId';
      bindParams.corpId = corpId.toUpperCase();
    }

    query += ' ORDER BY p.FIRST_NAME, p.LAST_NAME';
    
    if (limit) {
      query += ` FETCH FIRST ${limit} ROWS ONLY`;
    }

    const results = await this.executeQuery<UserData>(query, bindParams);

    return {
      found: results.length > 0,
      singleMatch: results.length === 1,
      results,
      searchType: lastName ? 'FULL_NAME' : 'PARTIAL_NAME'
    };
  }

  /**
   * Get all users for a specific corporation
   * 
   * @param corpId - Corporation ID (e.g., "ADANI", "MMT")
   * @param options - Query options (limit, offset)
   * @returns List of users in the corporation
   */
  static async getUsersByCorpId(
    corpId: string,
    options: QueryOptions = {}
  ): Promise<UserData[]> {
    const { limit = 1000 } = options;
    
    const query = `
      SELECT DISTINCT
        l.USER_ID,
        l.SIG_LOGIN_ID,
        l.SIG_PASSWORD,
        l.CORP_ID,
        l.SIG_EMAIL_ID,
        p.FIRST_NAME,
        p.LAST_NAME,
        p.MIDDLE_NAME
      FROM CORP_EMP_LOGIN l
      LEFT JOIN CORP_EMP_INDIVIDUAL_PROFILE p ON l.USER_ID = p.USER_ID
      WHERE UPPER(l.CORP_ID) = :corpId
      ORDER BY p.FIRST_NAME, p.LAST_NAME
      FETCH FIRST ${limit} ROWS ONLY
    `;

    return await this.executeQuery<UserData>(query, {
      corpId: corpId.toUpperCase()
    });
  }

  /**
   * Verify user exists in database
   * 
   * @param userId - User ID to verify
   * @returns true if user exists, false otherwise
   */
  static async verifyUserExists(userId: string): Promise<boolean> {
    const user = await this.getUserByUserId(userId);
    return user !== null;
  }

  /**
   * Get user profile information
   * 
   * @param userId - User ID
   * @returns User profile data or null if not found
   */
  static async getUserProfile(userId: string): Promise<UserData | null> {
    return await this.getUserByUserId(userId);
  }

  /**
   * Check if user has password set
   * 
   * @param userId - User ID
   * @returns true if password exists, false otherwise
   */
  static async hasPassword(userId: string): Promise<boolean> {
    const user = await this.getUserByUserId(userId);
    return user !== null && user.SIG_PASSWORD !== null && user.SIG_PASSWORD.trim() !== '';
  }
}

