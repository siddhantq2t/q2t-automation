import React, { useEffect, useState } from 'react';
import { Report } from '../types';
import '../styles/shared.css';
import '../styles/TestReports.css';

const TestReports: React.FC = () => {
  const [reports, setReports] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadReports = async () => {
      try {
        const response = await fetch('/api/reports');
        const data = await response.json();
        setReports(data);
      } catch (error) {
        console.error('Error loading reports:', error);
      } finally {
        setLoading(false);
      }
    };

    loadReports();
    const interval = setInterval(loadReports, 10000);
    return () => clearInterval(interval);
  }, []);

  if (loading) {
    return (
      <div className="card full-width">
        <div className="card-header">
          <div className="card-icon">📄</div>
          <h2>Test Reports</h2>
        </div>
        <div className="empty-state">
          <div className="empty-icon">⏳</div>
          <p className="empty-title">Loading Reports...</p>
          <p className="empty-subtitle">Checking for available test reports</p>
        </div>
      </div>
    );
  }

  if (!reports || (!reports.html?.exists && !reports.allure?.exists && !reports.json?.exists)) {
    return (
      <div className="card full-width">
        <div className="card-header">
          <div className="card-icon">📄</div>
          <h2>Test Reports</h2>
        </div>
        <div className="empty-state">
          <div className="empty-icon">📄</div>
          <p className="empty-title">No Reports Available</p>
          <p className="empty-subtitle">Run tests to generate HTML, Allure, and JSON reports</p>
        </div>
      </div>
    );
  }

  return (
    <div className="card full-width">
      <div className="card-header">
        <div className="card-icon">📄</div>
        <h2>Test Reports</h2>
      </div>
      <div className="reports-section">
        {reports.html?.exists && (
          <a href={reports.html.url} target="_blank" className="report-link">
            <strong>{reports.html.name}</strong>
            <small>{reports.html.description}</small>
          </a>
        )}
        {reports.allure?.exists && (
          <a href={reports.allure.url} target="_blank" className="report-link">
            <strong>{reports.allure.name}</strong>
            <small>{reports.allure.description}</small>
          </a>
        )}
        {reports.json?.exists && (
          <a href={reports.json.url} target="_blank" className="report-link">
            <strong>{reports.json.name}</strong>
            <small>{reports.json.description}</small>
          </a>
        )}
        {reports.lastRun?.exists && (
          <a href={reports.lastRun.url} target="_blank" className="report-link">
            <strong>{reports.lastRun.name}</strong>
            <small>{reports.lastRun.description}</small>
          </a>
        )}
      </div>
    </div>
  );
};

export default TestReports;

