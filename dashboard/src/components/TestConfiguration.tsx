import React, { useState, useContext, useEffect } from 'react';
import type { TestConfig } from '../types';
import { useTestExecution } from '../hooks/useTestExecution';
import { TestExecutionContext } from '../context/TestExecutionContext';
import '../styles/shared.css';
import '../styles/TestConfiguration.css';

interface TestSuite {
  [key: string]: { name: string; path: string };
}

const TestConfiguration: React.FC = () => {
  const [config, setConfig] = useState<TestConfig>({
    environment: 'uat',
    browser: 'chromium',
    testSuite: 'all',
    workers: 4,
    retries: 1,
    headed: true,
    generateAllure: true,
    flowMode: 'normal',
  });

  const [testSuites, setTestSuites] = useState<TestSuite>({ 'all': { name: 'All Tests', path: 'tests' } });
  const [showCredentials, setShowCredentials] = useState(false);
  const contextExecution = useContext(TestExecutionContext);
  const execution = contextExecution || useTestExecution();
  const { runTests, isRunning } = execution;

  // Fetch test suites dynamically on component mount
  useEffect(() => {
    const fetchTestSuites = async () => {
      try {
        const response = await fetch('/api/config');
        const data = await response.json();
        if (data.testSuites) {
          setTestSuites(data.testSuites);
          // If current testSuite doesn't exist, reset to 'all'
          if (!data.testSuites[config.testSuite]) {
            setConfig(prev => ({ ...prev, testSuite: 'all' }));
          }
        }
      } catch (error) {
        console.error('Failed to fetch test suites:', error);
      }
    };

    fetchTestSuites();
    // Refresh test suites every 30 seconds to pick up new test files
    const interval = setInterval(fetchTestSuites, 30000);
    return () => clearInterval(interval);
  }, []);

  const handleChange = (field: keyof TestConfig, value: any) => {
    setConfig(prev => ({ ...prev, [field]: value }));
  };

  const handleRunTests = async () => {
    try {
      await runTests(config);
    } catch (error) {
      console.error('Failed to run tests:', error);
    }
  };

  return (
    <div className="card">
      <div className="card-header">
        <div className="card-icon">⚙️</div>
        <h2>Test Configuration</h2>
      </div>

      <div className="form-group">
        <label>Environment</label>
        <select
          value={config.environment}
          onChange={(e) => handleChange('environment', e.target.value)}
        >
          <option value="staging">Staging</option>
          <option value="uat">UAT</option>
          <option value="production">Production</option>
        </select>
      </div>

      <div className="form-group">
        <label>Browser</label>
        <select
          value={config.browser}
          onChange={(e) => handleChange('browser', e.target.value)}
        >
          <option value="chromium">Chromium</option>
          <option value="firefox">Firefox</option>
          <option value="webkit">WebKit (Safari)</option>
          <option value="mobile-chrome">Mobile Chrome</option>
          <option value="mobile-safari">Mobile Safari</option>
        </select>
      </div>

      <div className="form-group">
        <label>Test Suite</label>
        <select
          value={config.testSuite}
          onChange={(e) => handleChange('testSuite', e.target.value)}
        >
          {Object.entries(testSuites).map(([key, suite]) => (
            <option key={key} value={key}>
              {suite.name}
            </option>
          ))}
        </select>
        <small className="form-hint">
          🔄 Test suites are automatically discovered from your test files
        </small>
      </div>

      <button
        className="btn-credentials"
        onClick={() => setShowCredentials(!showCredentials)}
      >
        🔐 Use Custom Credentials
      </button>

      {showCredentials && (
        <div className="credential-fields">
          <div className="form-group">
            <label>Custom Username</label>
            <input
              type="text"
              value={config.customUsername || ''}
              onChange={(e) => handleChange('customUsername', e.target.value)}
              placeholder="Optional"
            />
          </div>
          <div className="form-group">
            <label>Custom Password</label>
            <input
              type="password"
              value={config.customPassword || ''}
              onChange={(e) => handleChange('customPassword', e.target.value)}
              placeholder="Optional"
            />
          </div>
        </div>
      )}

      <div className="form-row">
        <div className="form-group">
          <label>Workers (Parallel)</label>
          <input
            type="number"
            value={config.workers}
            onChange={(e) => handleChange('workers', parseInt(e.target.value))}
            min="1"
            max="10"
          />
        </div>
        <div className="form-group">
          <label>Retries</label>
          <input
            type="number"
            value={config.retries}
            onChange={(e) => handleChange('retries', parseInt(e.target.value))}
            min="0"
            max="5"
          />
        </div>
      </div>

      <div className="form-group">
        <div className="checkbox-group">
          <input
            type="checkbox"
            id="headed"
            checked={config.headed || (config.flowMode && config.flowMode !== 'normal')}
            onChange={(e) => handleChange('headed', e.target.checked)}
            disabled={!!(config.flowMode && config.flowMode !== 'normal')}
          />
          <label htmlFor="headed">Run in Headed Mode (Show Browser)</label>
        </div>
      </div>

      <div className="form-group">
        <label>Flow debug mode</label>
        <select
          value={config.flowMode || 'normal'}
          onChange={(e) => {
            const mode = e.target.value as TestConfig['flowMode'];
            setConfig((prev) => ({
              ...prev,
              flowMode: mode,
              headed: mode && mode !== 'normal' ? true : prev.headed,
              retries: mode && mode !== 'normal' ? 0 : prev.retries,
            }));
          }}
        >
          <option value="normal">Normal (full E2E)</option>
          <option value="guide">Guide — stop at review, you drive</option>
          <option value="dynamic">Dynamic — auto until stuck, then pause</option>
          <option value="capture">Capture — record clicks → captures/*.json</option>
        </select>
        <small className="form-hint">
          Guide/Dynamic work with MyBiz INT Funnel. Capture runs flow-capture manual spec (Inspector →
          Resume → JSON under test-results/captures/). Needs local headed Inspector (not Docker Xvfb-only).
        </small>
      </div>

      <div className="form-group">
        <div className="checkbox-group">
          <input
            type="checkbox"
            id="generateAllure"
            checked={config.generateAllure}
            onChange={(e) => handleChange('generateAllure', e.target.checked)}
          />
          <label htmlFor="generateAllure">Generate Allure Report</label>
        </div>
      </div>

      <button
        className="btn btn-primary"
        onClick={handleRunTests}
        disabled={isRunning}
        id="runBtn"
      >
        <span>{isRunning ? '⏳' : '▶'}</span>
        <span>{isRunning ? 'Running...' : 'Run Tests'}</span>
      </button>
    </div>
  );
};

export default TestConfiguration;

