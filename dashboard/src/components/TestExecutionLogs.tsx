import React, { useEffect, useState } from 'react';
import { TestLog } from '../types';
import '../styles/shared.css';
import '../styles/TestExecutionLogs.css';

const TestExecutionLogs: React.FC = () => {
  const [logs, setLogs] = useState<TestLog[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadLogs = async () => {
      try {
        const response = await fetch('/api/test/logs');
        const data = await response.json();
        setLogs(data.logs || []);
      } catch (error) {
        console.error('Error loading logs:', error);
      } finally {
        setLoading(false);
      }
    };

    loadLogs();
    const interval = setInterval(loadLogs, 15000);
    return () => clearInterval(interval);
  }, []);

  if (loading) {
    return (
      <div className="card full-width">
        <div className="card-header">
          <div className="card-icon">📝</div>
          <h2>Test Execution Logs</h2>
        </div>
        <div className="empty-state">
          <div className="empty-icon">⏳</div>
          <p className="empty-title">Loading Logs...</p>
          <p className="empty-subtitle">Retrieving test execution logs</p>
        </div>
      </div>
    );
  }

  if (logs.length === 0) {
    return (
      <div className="card full-width">
        <div className="card-header">
          <div className="card-icon">📝</div>
          <h2>Test Execution Logs</h2>
        </div>
        <div className="empty-state">
          <div className="empty-icon">📝</div>
          <p className="empty-title">No Test Logs Available</p>
          <p className="empty-subtitle">Test execution logs will appear here after running tests</p>
        </div>
      </div>
    );
  }

  const firstFive = logs.slice(0, 5);
  const rest = logs.slice(5);

  return (
    <div className="card full-width">
      <div className="card-header">
        <div className="card-icon">📝</div>
        <h2>Test Execution Logs</h2>
      </div>
      <div className="logs-container">
        {[...firstFive, ...rest].map((log, index) => (
          <div key={log.name} className="log-card">
            <div className="log-header">
              <strong>{log.displayName || log.name}</strong>
              {log.testInfo && (
                <span className={`badge badge-${log.testInfo.status}`}>{log.testInfo.status}</span>
              )}
            </div>
            <div className="log-info">
              <div><strong>Size:</strong> {(log.size / 1024).toFixed(2)} KB</div>
              <div><strong>Date:</strong> {new Date(log.modified).toLocaleString()}</div>
              {log.testInfo && (
                <>
                  <div><strong>Env:</strong> {log.testInfo.environment} • {log.testInfo.browser} • {log.testInfo.testSuite}</div>
                  {log.testInfo.progress && (
                    <div className="log-results">
                      ✅ {log.testInfo.progress.passed || 0} ❌ {log.testInfo.progress.failed || 0} ⏭ {log.testInfo.progress.skipped || 0}
                    </div>
                  )}
                </>
              )}
            </div>
            {log.testInfo?.status === 'failed' && log.testInfo.progress && log.testInfo.progress.failed > 0 && (
              <div className="log-warning">
                ⚠️ {log.testInfo.progress.failed} test(s) failed
              </div>
            )}
            <a href={log.path} target="_blank" className="log-link">View Log →</a>
          </div>
        ))}
      </div>
      {logs.length > 5 && (
        <div className="logs-footer">
          <span>📜</span> Showing {logs.length} logs. First 5 visible, scroll horizontally → to see more
        </div>
      )}
    </div>
  );
};

export default TestExecutionLogs;

