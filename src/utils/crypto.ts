/**
 * Cryptographic Utilities
 * Password encoding and hashing functions
 */

import crypto from 'crypto';

/**
 * Encode text using SHA-256
 * Matches the backend implementation: Util.encodeText(text, "SHA-256")
 */
export function sha256Encode(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

/**
 * Encode password for Q2T login
 * Applies SHA-256 encoding as required by Q2T backend
 */
export function encodePassword(password: string): string {
  return sha256Encode(password);
}

