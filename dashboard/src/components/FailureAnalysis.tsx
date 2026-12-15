import React, { useEffect, useState } from 'react';
import '../styles/shared.css';
import '../styles/FailureAnalysis.css';

interface FailurePattern {
  type: string;
  count: number;
  percentage: number;
  tests: string[];
  trend: 'increasing' | 'decreasing' | 'stable';
  lastOccurrence: string;
}

interface RootCauseInsights {
  totalFailures: number;
  uniqueFailures: number;
  patterns: FailurePattern[];
  flakyTests: string[];
  mostCommonCause: string;
  recommendations: string[];
  failureRate: number;
  trend: {
    last7Days: number;
    last30Days: number;
    change: number;
  };
}

const FailureAnalysis: React.FC = () => {
  const [insights, setInsights] = useState<RootCauseInsights | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadAnalysis = async () => {
      try {
        const response = await fetch('/api/failures/analysis');
        const data = await response.json();
        setInsights(data);
      } catch (error) {
        console.error('Error loading failure analysis:', error);
      } finally {
        setLoading(false);
      }
    };

    loadAnalysis();
    const interval = setInterval(loadAnalysis, 30000); // Refresh every 30 seconds
    return () => clearInterval(interval);
  }, []);

  if (loading) {
    return (
      <div className="card full-width">
        <div className="card-header">
          <div className="card-icon">🔍</div>
          <h2>Failure Root Cause Analysis</h2>
        </div>
        <div className="empty-state">
          <div className="empty-icon">⏳</div>
          <p className="empty-title">Loading Analysis...</p>
          <p className="empty-subtitle">Analyzing test failures and patterns</p>
        </div>
      </div>
    );
  }

  if (!insights || insights.totalFailures === 0) {
    return (
      <div className="card full-width">
        <div className="card-header">
          <div className="card-icon">🔍</div>
          <h2>Failure Root Cause Analysis</h2>
        </div>
        <div className="empty-state">
          <div className="empty-icon">✅</div>
          <p className="empty-title">No Failures Detected</p>
          <p className="empty-subtitle">All tests are passing. Great job!</p>
        </div>
      </div>
    );
  }

  const getFailureTypeIcon = (type: string) => {
    const icons: Record<string, string> = {
      timeout: '⏱️',
      element_not_found: '🔍',
      assertion_failed: '❌',
      network_error: '🌐',
      javascript_error: '💻',
      navigation_error: '🧭',
      authentication_error: '🔐',
      flaky_test: '🔄',
      environment_issue: '⚠️',
      data_issue: '📊',
      unknown: '❓',
    };
    return icons[type] || '❓';
  };

  const getTrendIcon = (trend: string) => {
    if (trend === 'increasing') return '📈';
    if (trend === 'decreasing') return '📉';
    return '➡️';
  };

  const formatFailureType = (type: string) => {
    return type
      .split('_')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  };

  return (
    <div className="card full-width">
      <div className="card-header">
        <div className="card-icon">🔍</div>
        <h2>Failure Root Cause Analysis</h2>
      </div>

      <div className="failure-analysis-content">
        {/* Summary Stats */}
        <div className="analysis-summary">
          <div className="stat-card">
            <div className="stat-value">{insights.totalFailures}</div>
            <div className="stat-label">Total Failures</div>
          </div>
          <div className="stat-card">
            <div className="stat-value">{insights.uniqueFailures}</div>
            <div className="stat-label">Unique Tests</div>
          </div>
          <div className="stat-card">
            <div className="stat-value">{insights.failureRate.toFixed(1)}%</div>
            <div className="stat-label">Failure Rate</div>
          </div>
          <div className="stat-card">
            <div className="stat-value">{insights.flakyTests.length}</div>
            <div className="stat-label">Flaky Tests</div>
          </div>
        </div>

        {/* Trend */}
        {insights.trend && (
          <div className="trend-section">
            <h3>📊 Failure Trends</h3>
            <div className="trend-stats">
              <div className="trend-item">
                <span className="trend-label">Last 7 Days:</span>
                <span className="trend-value">{insights.trend.last7Days}</span>
              </div>
              <div className="trend-item">
                <span className="trend-label">Last 30 Days:</span>
                <span className="trend-value">{insights.trend.last30Days}</span>
              </div>
              <div className="trend-item">
                <span className="trend-label">Change:</span>
                <span className={`trend-value ${insights.trend.change > 0 ? 'trend-up' : insights.trend.change < 0 ? 'trend-down' : ''}`}>
                  {insights.trend.change > 0 ? '+' : ''}{insights.trend.change.toFixed(1)}%
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Most Common Cause */}
        <div className="most-common-cause">
          <h3>🎯 Most Common Cause</h3>
          <div className="cause-badge">
            {getFailureTypeIcon(insights.mostCommonCause)}
            <span>{formatFailureType(insights.mostCommonCause)}</span>
          </div>
        </div>

        {/* Failure Patterns */}
        <div className="patterns-section">
          <h3>📋 Failure Patterns</h3>
          <div className="patterns-grid">
            {insights.patterns.map((pattern, index) => (
              <div key={index} className="pattern-card">
                <div className="pattern-header">
                  <span className="pattern-icon">{getFailureTypeIcon(pattern.type)}</span>
                  <span className="pattern-type">{formatFailureType(pattern.type)}</span>
                  <span className="pattern-trend">{getTrendIcon(pattern.trend)}</span>
                </div>
                <div className="pattern-stats">
                  <div className="pattern-count">{pattern.count} failures</div>
                  <div className="pattern-percentage">{pattern.percentage.toFixed(1)}%</div>
                </div>
                {pattern.tests.length > 0 && (
                  <div className="pattern-tests">
                    <strong>Affected Tests ({pattern.tests.length}):</strong>
                    <ul>
                      {pattern.tests.slice(0, 3).map((test, i) => (
                        <li key={i}>{test}</li>
                      ))}
                      {pattern.tests.length > 3 && (
                        <li className="more-tests">+{pattern.tests.length - 3} more</li>
                      )}
                    </ul>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Flaky Tests */}
        {insights.flakyTests.length > 0 && (
          <div className="flaky-tests-section">
            <h3>🔄 Flaky Tests</h3>
            <div className="flaky-tests-list">
              {insights.flakyTests.map((test, index) => (
                <div key={index} className="flaky-test-item">
                  {test}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Recommendations */}
        {insights.recommendations.length > 0 && (
          <div className="recommendations-section">
            <h3>💡 Recommendations</h3>
            <ul className="recommendations-list">
              {insights.recommendations.map((rec, index) => (
                <li key={index}>{rec}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
};

export default FailureAnalysis;

