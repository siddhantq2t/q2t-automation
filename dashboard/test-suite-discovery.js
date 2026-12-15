/**
 * Dashboard test suite catalog — MyBiz funnel + Chatbot, grouped by service.
 * Funnel specs under tests/ui/funnel; chatbot under tests/ui/chatbot.
 * login/dashboard/requisition etc. excluded from dashboard.
 */

const fs = require('fs');
const path = require('path');

/** @typedef {{ name: string, path: string, service: string, serviceLabel: string }} SuiteConfig */

/**
 * Curated MyBiz funnel suites for the dashboard.
 * Add new rows here when a new funnel sanity lands (flights / hotels / …).
 * @returns {Record<string, SuiteConfig & { name?: string }>}
 */
function getCuratedFunnelSuites() {
  return {
    'mybiz-int-funnel': {
      name: 'Flights Int Official (Mybiz)',
      path: 'tests/ui/funnel/mybiz-int-funnel.sanity.spec.ts',
      service: 'flights',
      serviceLabel: 'Flights',
    },
    'mybiz-int-funnel-rt': {
      name: 'Flights Int Official (Mybiz) (RT)',
      path: 'tests/ui/funnel/mybiz-int-funnel-rt.sanity.spec.ts',
      service: 'flights',
      serviceLabel: 'Flights',
    },
    'q2t-dom-flight': {
      name: 'Flights Dom Official (Q2T)',
      path: 'tests/ui/funnel/q2t-dom-flight.sanity.spec.ts',
      service: 'flights',
      serviceLabel: 'Flights',
    },
    'personal-travel-int-flight': {
      name: 'Flights Int Personal (Mybiz)',
      path: 'tests/ui/funnel/personal-travel-int-flight.sanity.spec.ts',
      service: 'flights',
      serviceLabel: 'Flights',
    },
    'personal-travel-dom-flight': {
      name: 'Flights Dom Personal (Q2T) (RT)',
      path: 'tests/ui/funnel/personal-travel-dom-flight.sanity.spec.ts',
      service: 'flights',
      serviceLabel: 'Flights',
    },
    'mybiz-dom-hotel-funnel': {
      name: 'Hotel Dom Official',
      path: 'tests/ui/funnel/mybiz-dom-hotel-funnel.sanity.spec.ts',
      service: 'hotels',
      serviceLabel: 'Hotels',
    },
    'hotel-dom-funnel-pages': {
      name: 'Hotel Dom Funnel Pages',
      path: 'tests/ui/funnel/hotel-dom-funnel-pages.sanity.spec.ts',
      service: 'hotels',
      serviceLabel: 'Hotels',
    },
    'personal-travel-hotel': {
      name: 'Hotel Dom Personal',
      path: 'tests/ui/funnel/personal-travel-hotel.spec.ts',
      service: 'hotels',
      serviceLabel: 'Hotels',
    },
    'personal-travel-int-hotel': {
      name: 'Hotel Int Personal',
      path: 'tests/ui/funnel/personal-travel-int-hotel.sanity.spec.ts',
      service: 'hotels',
      serviceLabel: 'Hotels',
    },
    'chatbot-ui': {
      name: 'Q2T.AI Assistance Chatbot UI Tests',
      path: 'tests/ui/chatbot/chatbot.ui.spec.ts',
      service: 'chatbot',
      serviceLabel: 'Chatbot',
    },
  };
}

/**
 * Discover test suites (dashboard catalog).
 * Returns suites object + preserves 'all' for run-everything / backwards compat.
 */
function discoverTestSuites() {
  const testsDir = path.join(__dirname, '..');
  const curated = getCuratedFunnelSuites();
  const suites = {
    all: { name: 'All MyBiz Funnel Tests', path: 'tests/ui/funnel', service: 'all', serviceLabel: 'All' },
  };

  for (const [key, suite] of Object.entries(curated)) {
    const fullPath = path.join(testsDir, suite.path);
    if (!fs.existsSync(fullPath)) {
      console.warn(`[TEST_DISCOVERY] Skipping missing suite file: ${suite.path}`);
      continue;
    }
    const describeTitle = extractDescribeTitle(fullPath);
    suites[key] = {
      ...suite,
      name: describeTitle || suite.name,
    };
    console.log(`[TEST_DISCOVERY] Suite ${key}: ${suites[key].path} (${suites[key].name}) [${suite.serviceLabel}]`);
  }

  return suites;
}

/**
 * Service groups for dashboard UI (Flights → suites, Hotels → suites).
 * @returns {{ service: string, serviceLabel: string, suites: { key: string, name: string, path: string }[] }[]}
 */
function getSuiteServiceGroups() {
  const suites = discoverTestSuites();
  /** @type {Map<string, { service: string, serviceLabel: string, suites: any[] }>} */
  const groups = new Map();

  for (const [key, suite] of Object.entries(suites)) {
    if (key === 'all' || !suite.service || suite.service === 'all') continue;
    if (!groups.has(suite.service)) {
      groups.set(suite.service, {
        service: suite.service,
        serviceLabel: suite.serviceLabel || suite.service,
        suites: [],
      });
    }
    groups.get(suite.service).suites.push({
      key,
      name: suite.name,
      path: suite.path,
    });
  }

  // Stable order: flights, hotels, chatbot, then any new services alphabetically
  const order = ['flights', 'hotels', 'chatbot'];
  return [...groups.values()].sort((a, b) => {
    const ai = order.indexOf(a.service);
    const bi = order.indexOf(b.service);
    if (ai === -1 && bi === -1) return a.serviceLabel.localeCompare(b.serviceLabel);
    if (ai === -1) return 1;
    if (bi === -1) return -1;
    return ai - bi;
  });
}

function capitalize(str) {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1);
}

function extractDescribeTitle(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    // Matches test.describe('…') and test.describe.serial('…')
    const match = content.match(/test\.describe(?:\.\w+)?\s*\(\s*['"]([^'"]+)['"]/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function getTestSuiteConfig(suiteKey) {
  const suites = discoverTestSuites();
  return suites[suiteKey] || null;
}

function testSuiteExists(suiteKey) {
  const suites = discoverTestSuites();
  return suiteKey in suites;
}

module.exports = {
  discoverTestSuites,
  getSuiteServiceGroups,
  getCuratedFunnelSuites,
  getTestSuiteConfig,
  testSuiteExists,
  capitalize,
};
