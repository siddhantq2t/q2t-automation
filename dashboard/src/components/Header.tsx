import React from 'react';
import '../styles/Header.css';

const Header: React.FC = () => {
  return (
    <div className="header">
      <div className="header-top">
        <div>
          <div className="q2t-logo">
            <img
              src="/assets/images/q2tIcon.svg"
              alt="Quest2Travel"
              onError={(e) => {
                const target = e.target as HTMLImageElement;
                target.style.display = 'none';
                const fallback = target.nextElementSibling as HTMLElement;
                if (fallback) fallback.style.display = 'flex';
              }}
            />
            <div style={{ display: 'none', flexDirection: 'column', alignItems: 'flex-start' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  fontFamily: 'Inter, sans-serif',
                  fontWeight: 700,
                  fontSize: '24px',
                  lineHeight: 1,
                  marginBottom: '2px',
                }}
              >
                <span style={{ color: '#1e3a8a' }}>Quest</span>
                <span style={{ color: '#dc2626', margin: '0 2px' }}>2</span>
                <span style={{ color: '#1e3a8a' }}>Travel</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', fontSize: '11px', color: '#8B0000' }}>
                <span style={{ marginRight: '3px' }}>by make</span>
                <span
                  style={{
                    background: '#dc2626',
                    color: 'white',
                    padding: '1px 4px',
                    borderRadius: '3px',
                    fontStyle: 'italic',
                    margin: '0 3px',
                  }}
                >
                  my
                </span>
                <span style={{ marginLeft: '3px' }}>trip</span>
              </div>
            </div>
          </div>
          <div className="header-content-wrapper">
            <h1>Automation Control Dashboard</h1>
          </div>
        </div>
        <div className="header-badge">
          <span>●</span>
          <span>System Operational</span>
        </div>
      </div>
    </div>
  );
};

export default Header;
