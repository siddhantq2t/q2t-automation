# Q2T Automation Framework

Comprehensive End-to-End Automation Framework for Quest2Travel Platform - Covering UI, API, and Integration Testing.

## 🎯 **Project Overview**

This framework automates the Quest2Travel (Q2T) corporate travel management platform, focusing on:
- **Login Module** (Phase 1) ✅
- **Dashboard/Home Module** (Phase 2) 🚧
- **Travel Requisition Module** (Phase 3) 🚧

## 🚀 **Tech Stack**

- **UI Testing**: Playwright (TypeScript)
- **API Testing**: Playwright Test (REST API)
- **Language**: TypeScript 5.3
- **Test Runner**: Playwright Test
- **Reporting**: Allure, HTML, JSON
- **CI/CD Ready**: GitHub Actions, Jenkins compatible

## 📂 **Project Structure**

```
q2t-automation/
├── src/
│   ├── api/              # API clients
│   │   ├── base.api.ts
│   │   └── login.api.ts
│   ├── pages/            # Page Objects
│   │   ├── base.page.ts
│   │   └── login.page.ts
│   ├── models/           # Type definitions
│   │   └── login.models.ts
│   ├── config/           # Configuration
│   │   ├── env.config.ts
│   │   └── constants.ts
│   ├── utils/            # Utilities
│   │   └── logger.ts
│   └── fixtures/         # Test data
├── tests/
│   ├── ui/               # UI tests
│   │   └── login/
│   └── api/              # API tests
│       └── login/
├── playwright.config.ts
├── tsconfig.json
└── package.json
```

## ⚙️ **Setup Instructions**

### **1. Prerequisites**
- Node.js 18+ (LTS recommended)
- npm or yarn

### **2. Installation**

```bash
# Clone the repository
cd q2t-automation

# Install dependencies
npm install

# Install Playwright browsers
npx playwright install
```

### **3. Environment Configuration**

Create environment-specific `.env` files:

**`.env.staging`**
```env
BASE_URL=https://staging.quest2travel.org
API_BASE_URL=https://staging.quest2travel.org
TEST_USERNAME=mmtsiddhant_employe
TEST_PASSWORD=Quest@2025
ENV=staging
```

**`.env.uat`**
```env
BASE_URL=https://corporate.quest2travel.org
API_BASE_URL=https://corporate.quest2travel.org
TEST_USERNAME=mmtsiddhant_employe
TEST_PASSWORD=Quest@2025
ENV=uat
```

**`.env.production`**
```env
BASE_URL=https://corporate.quest2travel.in
API_BASE_URL=https://corporate.quest2travel.in
TEST_USERNAME=mmttest_mmt
TEST_PASSWORD=Quest@2025
ENV=production
```

## 🧪 **Running Tests**

### **Run All Tests**
```bash
npm test                    # Default environment (staging)
npm run test:staging       # Staging environment
npm run test:uat          # UAT environment
npm run test:prod         # Production environment
```

### **Run Login Tests Only**
```bash
npm run test:login         # Login UI tests
npm run test:login:staging # Login on staging
npm run test:login:uat     # Login on UAT
```

### **Run in UI Mode** (Interactive)
```bash
npm run test:ui
```

### **Run in Headed Mode** (See browser)
```bash
npm run test:headed
```

### **Debug Mode**
```bash
npm run test:debug
```

### **Run Specific Test**
```bash
npx playwright test tests/ui/login/login.spec.ts
```

## 📊 **Reports**

### **HTML Report**
```bash
npm run report
```

### **Allure Report**
```bash
npm run allure:generate
npm run allure:open
```

### **JSON Report**
Results available in: `test-results/results.json`

## 🧩 **Test Coverage**

### **Login Module (Phase 1)** ✅

#### **UI Tests** (`tests/ui/login/`)
- ✅ TC_LOGIN_001: Verify login page loads
- ✅ TC_LOGIN_002: Successful login with valid credentials
- ✅ TC_LOGIN_003: Login fails with invalid username
- ✅ TC_LOGIN_004: Login fails with invalid password
- ✅ TC_LOGIN_005: Login fails with empty credentials
- ✅ TC_LOGIN_006: Verify password field masking
- ✅ TC_LOGIN_007: Verify forgot password link
- ✅ TC_LOGIN_008: Special characters validation
- ✅ TC_LOGIN_009: Session persistence
- ✅ TC_LOGIN_010: Remember Me functionality

#### **API Tests** (`tests/api/login/`)
- ✅ TC_LOGIN_API_001: Successful login API
- ✅ TC_LOGIN_API_002: Invalid username
- ✅ TC_LOGIN_API_003: Invalid password
- ✅ TC_LOGIN_API_004: Empty username
- ✅ TC_LOGIN_API_005: Empty password
- ✅ TC_LOGIN_API_006: Response time validation
- ✅ TC_LOGIN_API_007: Password encryption (SHA-256)
- ✅ TC_LOGIN_API_008: Trace ID in headers
- ✅ TC_LOGIN_API_009: Remember Me flag
- ✅ TC_LOGIN_API_010: Session token verification

### **Dashboard Module (Phase 2)** 🚧
Coming soon...

### **Requisition Module (Phase 3)** 🚧
Coming soon...

## 🎨 **Features**

### **Current Features (Phase 1)**
- ✅ Multi-environment support (Staging, UAT, Prod)
- ✅ Page Object Model (POM)
- ✅ API Testing with Playwright
- ✅ Trace ID generation for request tracking
- ✅ Custom logging (Winston)
- ✅ Screenshot on failure
- ✅ Video on failure
- ✅ Parallel execution
- ✅ Retry mechanism
- ✅ Multiple browser support (Chromium, Firefox, WebKit)
- ✅ Mobile viewport testing

### **Upcoming Features**
- 🚧 AI-powered self-healing locators
- 🚧 Visual regression testing
- 🚧 Performance testing integration
- 🚧 Accessibility testing
- 🚧 CI/CD pipeline
- 🚧 Docker support

## 🔧 **Configuration**

### **Playwright Config** (`playwright.config.ts`)
- Timeout: 60 seconds per test
- Retries: 1 (2 on CI)
- Workers: 4 parallel (1 on CI)
- Browsers: Chromium, Firefox, WebKit, Mobile Chrome, Mobile Safari

### **TypeScript Config** (`tsconfig.json`)
- Path aliases for clean imports
- Strict mode enabled
- ES2020 target

## 📝 **Development Guidelines**

### **Writing Tests**
1. Follow Page Object Model pattern
2. Use meaningful test names (TC_MODULE_###)
3. Add proper assertions
4. Use fixtures for test data
5. Log important actions

### **Code Style**
```bash
# Run linter
npm run lint

# Fix linting issues
npm run lint:fix

# Format code
npm run format
```

### **Generating Locators**
```bash
# Launch Playwright Inspector
npm run codegen

# For specific environment
npm run codegen:staging
```

## 🐛 **Debugging**

### **Debug Single Test**
```bash
npx playwright test tests/ui/login/login.spec.ts --debug
```

### **View Trace**
```bash
npx playwright show-trace trace.zip
```

### **View Screenshots**
Screenshots are saved in `test-results/` on failure.

## 📚 **Resources**

- [Playwright Documentation](https://playwright.dev/)
- [TypeScript Handbook](https://www.typescriptlang.org/docs/)
- [Allure Reports](https://docs.qameta.io/allure/)
- [Q2T Backend Repo](../Corp-Q2T-CBackend/)
- [Q2T Frontend Repo](../Corp-Q2T-UI/)

## 👥 **Contributors**

- Automation Team

## 📄 **License**

MIT License

---

## 🚦 **Next Steps**

### **Phase 1 Validation** (Week 1)
1. Run all login tests on Staging ✅
2. Run all login tests on UAT
3. Run all login tests on Prod
4. Fix any failing tests
5. Review test coverage

### **Phase 2** (Week 2-3)
1. Implement Dashboard Page Object
2. Implement Dashboard API client
3. Write Dashboard tests
4. Validate on all environments

### **Phase 3** (Week 4-6)
1. Implement Requisition Page Object
2. Implement Requisition API client
3. Write Requisition tests
4. Validate on all environments

---

**Status**: Phase 1 (Login Module) - Ready for Testing ✅

