import React, { useEffect, useState, useContext } from 'react';
import { TestRun } from '../types';
import { TestExecutionContext } from '../context/TestExecutionContext';
import '../styles/shared.css';
import '../styles/TestStatus.css';

const TestStatus: React.FC = () => {
  const testExecution = useContext(TestExecutionContext);
  if (!testExecution) {
    throw new Error('TestStatus must be used within TestExecutionContext.Provider');
  }

  const { currentTestId, stopTest, getTestStatus } = testExecution;
  const [testData, setTestData] = useState<TestRun | null>(null);
  const [stopping, setStopping] = useState(false);

  useEffect(() => {
    if (!currentTestId) {
      setTestData(null);
      return;
    }

    const interval = setInterval(async () => {
      const status = await getTestStatus(currentTestId);
      if (status) {
        setTestData(status);
        if (status.status === 'completed' || status.status === 'failed' || status.status === 'stopped') {
          clearInterval(interval);
        }
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [currentTestId, getTestStatus]);

  const handleStop = async () => {
    if (!currentTestId) return;
    setStopping(true);
    try {
      await stopTest(currentTestId);
    } finally {
      setStopping(false);
    }
  };

  if (!currentTestId) {
    return null;
  }

  const showStop = !testData || testData.status === 'running';

  return (
    <div className="card status-card">
      <div className="status-card-header">
        <div className="card-header-left">
          <div className="card-icon">◎</div>
          <h2>Test Status</h2>
        </div>
        {showStop && (
          <button
            type="button"
            className="btn-stop is-visible"
            onClick={handleStop}
            disabled={stopping}
            aria-label="Stop test"
          >
            <span className="btn-stop-icon" aria-hidden="true" />
            <span className="btn-stop-label">{stopping ? 'Stopping…' : 'Stop'}</span>
          </button>
        )}
      </div>
      <div className="status-content">
        {!testData ? (
          <div className="status-strip">
            <div className="status-strip-main">
              <p className="status-title">
                <span className="status-indicator status-running" />
                Starting…
              </p>
            </div>
          </div>
        ) : (
          <div className="status-strip">
            <div className="status-strip-main">
              <div className="status-header">
                <span className={`status-indicator status-${testData.status}`} />
                <strong className="status-title">{testData.displayName}</strong>
              </div>
              <div className="status-badges">
                <span className="badge badge-env">{testData.environment}</span>
                <span className="badge badge-browser">{testData.browser}</span>
                <span className="badge badge-suite">{testData.testSuite}</span>
              </div>
              {testData.progress && (
                <div className="progress-info">
                  <span>✅ {testData.progress.passed} passed</span>
                  <span>❌ {testData.progress.failed} failed</span>
                  <span>⏭ {testData.progress.skipped} skipped</span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default TestStatus;
