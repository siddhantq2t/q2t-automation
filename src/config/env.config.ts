/**
 * Environment Configuration
 * Loads environment-specific settings from .env files
 */

export interface EnvConfig {
  baseUrl: string;
  apiBaseUrl: string;
  testUser: {
    username: string;
    password: string;
  };
  env: string;
  timeouts: {
    action: number;
    navigation: number;
  };
}

const config: EnvConfig = {
  baseUrl: process.env.BASE_URL || 'https://staging.quest2travel.org',
  apiBaseUrl: process.env.API_BASE_URL || 'https://staging.quest2travel.org',
  testUser: {
    username: process.env.TEST_USERNAME || 'mmtsiddhant_employe',
    password: process.env.TEST_PASSWORD || 'Quest@2025',
  },
  env: process.env.ENV || 'staging',
  timeouts: {
    action: parseInt(process.env.ACTION_TIMEOUT || '10000'),
    navigation: parseInt(process.env.NAVIGATION_TIMEOUT || '30000'),
  },
};

export default config;

