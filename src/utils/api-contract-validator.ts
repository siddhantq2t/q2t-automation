/**
 * API Contract Validator
 * Validates API responses against JSON schemas
 * Ensures API contracts are maintained across versions
 */

import Ajv, { JSONSchemaType, ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import logger from './logger';

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);

export class APIContractValidator {
  private static schemas: Map<string, ValidateFunction> = new Map();

  /**
   * Login Response Schema
   */
  static loginResponseSchema: JSONSchemaType<any> = {
    type: 'object',
    properties: {
      status: { type: 'string', enum: ['Success', 'Failed'] },
      data: {
        type: 'object',
        nullable: true,
        properties: {
          apiKey: { type: 'string' },
          empDetails: {
            type: 'object',
            properties: {
              userId: { type: 'string' },
              fullName: { type: 'string' },
              emailId: { type: 'string', format: 'email' },
              firstName: { type: 'string' },
              lastName: { type: 'string' },
              clientId: { type: 'string' },
              clientName: { type: 'string' },
            },
            required: ['userId', 'fullName', 'emailId'],
          },
          loginRedirectionLink: { type: 'string' },
        },
        required: ['apiKey', 'empDetails'],
      },
      errorDetails: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            code: { type: 'string' },
            message: { type: 'string' },
            type: { type: 'string' },
            service: { type: 'string' },
          },
        },
      },
    },
    required: ['status', 'errorDetails'],
  };

  /**
   * Dashboard Profile Response Schema
   */
  static profileResponseSchema: JSONSchemaType<any> = {
    type: 'object',
    properties: {
      status: { type: 'string', enum: ['Success', 'Failed'] },
      data: {
        type: 'object',
        nullable: true,
        properties: {
          userId: { type: 'string' },
          fullName: { type: 'string' },
          emailId: { type: 'string', format: 'email' },
          mobileNumber: { type: 'string' },
          clientId: { type: 'string' },
          clientName: { type: 'string' },
          isUserAppover: { type: 'string' },
          productTour: { type: 'boolean' },
        },
        required: ['userId', 'fullName', 'emailId'],
      },
      errorDetails: { type: 'array', items: { type: 'object' } },
    },
    required: ['status', 'errorDetails'],
  };

  /**
   * Travel Info Response Schema
   */
  static travelInfoResponseSchema: JSONSchemaType<any> = {
    type: 'object',
    properties: {
      status: { type: 'string', enum: ['Success', 'Failed'] },
      data: {
        type: 'object',
        nullable: true,
        properties: {
          bookingOptions: {
            type: 'array',
            nullable: true,
            items: {
              type: 'object',
              properties: {
                value: { type: 'string' },
                label: { type: 'string' },
              },
            },
          },
          tripTypeOptions: {
            type: 'array',
            nullable: true,
            items: {
              type: 'object',
              properties: {
                value: { type: 'string' },
                label: { type: 'string' },
              },
            },
          },
          fieldsToShow: {
            type: 'object',
            nullable: true,
            properties: {
              showPassport: { type: 'boolean' },
              showDateRange: { type: 'boolean' },
            },
          },
        },
      },
      errorDetails: { type: 'array', items: { type: 'object' } },
    },
    required: ['status', 'errorDetails'],
  };

  /**
   * My Trips Response Schema
   */
  static myTripsResponseSchema: JSONSchemaType<any> = {
    type: 'object',
    properties: {
      status: { type: 'string', enum: ['Success', 'Failed'] },
      data: {
        type: 'object',
        nullable: true,
        properties: {
          trips: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                tripId: { type: 'string' },
                fromCity: { type: 'string' },
                toCity: { type: 'string' },
                travelDate: { type: 'string' },
                status: { type: 'string' },
              },
            },
          },
        },
      },
      errorDetails: { type: 'array', items: { type: 'object' } },
    },
    required: ['status', 'errorDetails'],
  };

  /**
   * Register schema
   */
  static registerSchema(name: string, schema: JSONSchemaType<any>) {
    const validate = ajv.compile(schema);
    this.schemas.set(name, validate);
    logger.info(`[CONTRACT] Schema registered: ${name}`);
  }

  /**
   * Validate response against schema
   */
  static validate(schemaName: string, data: any): { valid: boolean; errors?: any[] } {
    const validator = this.schemas.get(schemaName);
    
    if (!validator) {
      logger.error(`[CONTRACT] Schema not found: ${schemaName}`);
      return { valid: false, errors: [{ message: `Schema ${schemaName} not found` }] };
    }

    const valid = validator(data);

    if (!valid) {
      logger.error(`[CONTRACT] Validation failed for ${schemaName}`);
      logger.error(`[CONTRACT] Errors: ${JSON.stringify(validator.errors, null, 2)}`);
      return { valid: false, errors: validator.errors || [] };
    }

    logger.info(`[CONTRACT] Validation passed for ${schemaName}`);
    return { valid: true };
  }

  /**
   * Validate login response
   */
  static validateLoginResponse(response: any): { valid: boolean; errors?: any[] } {
    const validate = ajv.compile(this.loginResponseSchema);
    const valid = validate(response);

    if (!valid) {
      logger.error('[CONTRACT] Login response validation failed');
      logger.error(`[CONTRACT] Errors: ${JSON.stringify(validate.errors, null, 2)}`);
      return { valid: false, errors: validate.errors || [] };
    }

    return { valid: true };
  }

  /**
   * Validate profile response
   */
  static validateProfileResponse(response: any): { valid: boolean; errors?: any[] } {
    const validate = ajv.compile(this.profileResponseSchema);
    const valid = validate(response);

    if (!valid) {
      logger.error('[CONTRACT] Profile response validation failed');
      logger.error(`[CONTRACT] Errors: ${JSON.stringify(validate.errors, null, 2)}`);
      return { valid: false, errors: validate.errors || [] };
    }

    return { valid: true };
  }

  /**
   * Validate travel info response
   */
  static validateTravelInfoResponse(response: any): { valid: boolean; errors?: any[] } {
    const validate = ajv.compile(this.travelInfoResponseSchema);
    const valid = validate(response);

    if (!valid) {
      logger.error('[CONTRACT] Travel info response validation failed');
      logger.error(`[CONTRACT] Errors: ${JSON.stringify(validate.errors, null, 2)}`);
      return { valid: false, errors: validate.errors || [] };
    }

    return { valid: true };
  }

  /**
   * Generate schema from response (for documentation)
   */
  static generateSchemaFromResponse(response: any): object {
    const generateType = (value: any): any => {
      if (value === null) return { type: 'null' };
      if (Array.isArray(value)) {
        return {
          type: 'array',
          items: value.length > 0 ? generateType(value[0]) : { type: 'object' },
        };
      }
      if (typeof value === 'object') {
        const properties: any = {};
        const required: string[] = [];
        
        Object.keys(value).forEach(key => {
          properties[key] = generateType(value[key]);
          required.push(key);
        });
        
        return {
          type: 'object',
          properties,
          required,
        };
      }
      
      return { type: typeof value };
    };

    return generateType(response);
  }

  /**
   * Compare two responses for contract drift
   */
  static compareResponses(expected: any, actual: any): { matches: boolean; differences: string[] } {
    const differences: string[] = [];

    const compare = (exp: any, act: any, path: string = '') => {
      if (typeof exp !== typeof act) {
        differences.push(`${path}: Type mismatch - expected ${typeof exp}, got ${typeof act}`);
        return;
      }

      if (Array.isArray(exp)) {
        if (!Array.isArray(act)) {
          differences.push(`${path}: Expected array, got ${typeof act}`);
          return;
        }
        if (exp.length > 0 && act.length > 0) {
          compare(exp[0], act[0], `${path}[0]`);
        }
      } else if (typeof exp === 'object' && exp !== null) {
        Object.keys(exp).forEach(key => {
          if (!(key in act)) {
            differences.push(`${path}.${key}: Missing in actual response`);
          } else {
            compare(exp[key], act[key], `${path}.${key}`);
          }
        });
      }
    };

    compare(expected, actual);

    return {
      matches: differences.length === 0,
      differences,
    };
  }
}

// Register schemas on import
APIContractValidator.registerSchema('loginResponse', APIContractValidator.loginResponseSchema);
APIContractValidator.registerSchema('profileResponse', APIContractValidator.profileResponseSchema);
APIContractValidator.registerSchema('travelInfoResponse', APIContractValidator.travelInfoResponseSchema);
APIContractValidator.registerSchema('myTripsResponse', APIContractValidator.myTripsResponseSchema);

