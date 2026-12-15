import React, { useEffect, useState } from 'react';
import { TestRun } from '../types';
import '../styles/shared.css';
import '../styles/TestRunsHistory.css';

const TestRunsHistory: React.FC = () => {
  const [runs, setRuns] = useState<TestRun[]>([]);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const loadRuns = async () => {
      try {
        const response = await fetch('/api/test/runs');
        const data = await response.json();
        setRuns(data);
      } catch (error) {
        console.error('Error loading test runs:', error);
      }
    };

    loadRuns();
    const interval = setInterval(loadRuns, 5000);
    return () => clearInterval(interval);
  }, []);

  const visibleRuns = showAll ? runs : runs.slice(0, 5);

  if (runs.length === 0) {
    return (
      <div className="card full-width">
        <div className="card-header">
          <div className="card-icon">📋</div>
          <h2>Test Runs History</h2>
        </div>
        <div className="empty-state">
          <div className="empty-icon">📊</div>
          <p className="empty-title">No Test Runs Yet</p>
          <p className="empty-subtitle">Test execution history will appear here after you run your first test</p>
        </div>
      </div>
    );
  }

  return (
    <div className="card full-width">
      <div className="card-header">
        <div className="card-icon">📋</div>
        <h2>Test Runs History</h2>
      </div>
      <div className="test-runs">
        {visibleRuns.map((run) => (
          <div key={run.id} className="test-run-item">
            <div className="run-header">
              <span className={`status-dot status-${run.status}`}></span>
              <strong>{run.displayName}</strong>
            </div>
            <div className="run-info">
              <span className="badge badge-env">{run.environment}</span>
              <span className="badge badge-browser">{run.browser}</span>
              <span className="badge badge-suite">{run.testSuite}</span>
            </div>
            {run.progress && (
              <div className="run-progress">
                ✅ {run.progress.passed} ❌ {run.progress.failed} ⏭ {run.progress.skipped}
              </div>
            )}
          </div>
        ))}
        {runs.length > 5 && (
          <button className="btn-view-all" onClick={() => setShowAll(!showAll)}>
            {showAll ? '▼ Show Less' : `▶ View All (${runs.length} total)`}
          </button>
        )}
      </div>
    </div>
  );
};

export default TestRunsHistory;

