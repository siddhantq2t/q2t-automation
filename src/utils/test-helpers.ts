/**
 * Test Helper Utilities
 * Provides utilities for test documentation and metadata
 */

import { TestInfo } from '@playwright/test';

/**
 * Add test purpose/description to test metadata
 * This will appear in HTML reports and help with debugging
 * 
 * @param testInfo - Playwright TestInfo object
 * @param purpose - Description of what the test verifies
 * @param conditions - Optional conditions when the test applies
 * @param expectedBehavior - Optional expected behavior description
 */
export function addTestPurpose(
  testInfo: TestInfo,
  purpose: string,
  conditions?: string,
  expectedBehavior?: string
): void {
  const description = [
    `Purpose: ${purpose}`,
    conditions ? `Conditions: ${conditions}` : null,
    expectedBehavior ? `Expected: ${expectedBehavior}` : null
  ].filter(Boolean).join('\n');

  testInfo.annotations.push({
    type: 'test-purpose',
    description: description
  });
}

/**
 * Add test metadata for better reporting
 */
export function addTestMetadata(
  testInfo: TestInfo,
  metadata: {
    purpose?: string;
    conditions?: string;
    expectedBehavior?: string;
    businessRule?: string;
    uiComponent?: string;
    apiEndpoint?: string;
  }
): void {
  if (metadata.purpose) {
    testInfo.annotations.push({
      type: 'purpose',
      description: metadata.purpose
    });
  }

  if (metadata.conditions) {
    testInfo.annotations.push({
      type: 'conditions',
      description: metadata.conditions
    });
  }

  if (metadata.expectedBehavior) {
    testInfo.annotations.push({
      type: 'expected',
      description: metadata.expectedBehavior
    });
  }

  if (metadata.businessRule) {
    testInfo.annotations.push({
      type: 'business-rule',
      description: metadata.businessRule
    });
  }

  if (metadata.uiComponent) {
    testInfo.annotations.push({
      type: 'ui-component',
      description: metadata.uiComponent
    });
  }

  if (metadata.apiEndpoint) {
    testInfo.annotations.push({
      type: 'api-endpoint',
      description: metadata.apiEndpoint
    });
  }
}

