# Test Documentation Guide

## Adding Test Purpose/Description to HTML Reports

To make test cases more understandable and easier to debug, we use Playwright's annotation system to add metadata that appears in HTML reports.

### How It Works

1. **Import the helper function:**
```typescript
import { addTestMetadata } from '../../../src/utils/test-helpers';
```

2. **Add metadata to your test:**
```typescript
test('TC_REQ_UI_024: "Add Traveller(s) to Group" button visible', async ({ page }, testInfo) => {
  // Add test purpose and metadata for HTML report
  addTestMetadata(testInfo, {
    purpose: 'Brief description of what the test verifies',
    conditions: 'When/under what conditions this test applies',
    expectedBehavior: 'What should happen when the test passes',
    businessRule: 'Business logic or policy this test validates',
    uiComponent: 'Which UI component is being tested',
    apiEndpoint: 'Which API endpoint is involved (if applicable)'
  });

  // ... rest of your test code
});
```

### Metadata Fields

- **purpose** (required): Brief description of what the test verifies
- **conditions** (optional): When/under what conditions this test applies
- **expectedBehavior** (optional): What should happen when the test passes
- **businessRule** (optional): Business logic or policy this test validates
- **uiComponent** (optional): Which UI component is being tested
- **apiEndpoint** (optional): Which API endpoint is involved (if applicable)

### Example

```typescript
test('TC_REQ_UI_024: "Add Traveller(s) to Group" button visible', async ({ page }, testInfo) => {
  addTestMetadata(testInfo, {
    purpose: 'Verifies that the "+ Add Traveller(s) to Group" button appears when expected based on business rules',
    conditions: 'Button is visible when: (1) bookingFor is NOT "MySelf", AND (2) no travellers have been added yet',
    expectedBehavior: 'Button should be visible when "Business Group" is selected and no travellers are added',
    businessRule: 'Users can only add additional travellers when booking for others (not for themselves)',
    uiComponent: 'AddTravellers component - span.addMoreTrl element'
  });

  // Test implementation...
});
```

### Viewing in HTML Report

1. Run your tests: `npm test`
2. Open the HTML report: `playwright-report/index.html`
3. Click on any test case
4. Scroll to the "Annotations" section
5. You'll see all the metadata you added:
   - **Purpose**: What the test does
   - **Conditions**: When it applies
   - **Expected**: Expected behavior
   - **Business Rule**: Business logic
   - **UI Component**: Component being tested
   - **API Endpoint**: API involved

### Benefits

- **Better Understanding**: Quickly understand what each test does without reading code
- **Easier Debugging**: Know the conditions and expected behavior when a test fails
- **Documentation**: Self-documenting tests that explain business rules
- **Onboarding**: New team members can understand tests faster

### Best Practices

1. **Always include `purpose`**: This is the most important field
2. **Be specific**: Don't just repeat the test name, explain what it verifies
3. **Include conditions**: Help others understand when the test applies
4. **Document business rules**: Explain why the test exists
5. **Reference components/APIs**: Help locate the code being tested

