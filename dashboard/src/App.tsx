import React from 'react';
import { useTestExecution } from './hooks/useTestExecution';
import { TestExecutionContext } from './context/TestExecutionContext';
import Header from './components/Header';
import TestConfiguration from './components/TestConfiguration';
import TestStatus from './components/TestStatus';
import TestRunsHistory from './components/TestRunsHistory';
import TestReports from './components/TestReports';
import TestExecutionLogs from './components/TestExecutionLogs';
import FailureAnalysis from './components/FailureAnalysis';
import './styles/shared.css';
import './styles/App.css';

const App: React.FC = () => {
  const testExecution = useTestExecution();
  const showStatus = Boolean(testExecution.currentTestId);

  return (
    <TestExecutionContext.Provider value={testExecution}>
      <div className="container">
        <Header />
        <div className="dashboard">
          <TestConfiguration />
          {showStatus && (
            <div className="dashboard-status">
              <TestStatus />
            </div>
          )}
        </div>
        <TestRunsHistory />
        <TestReports />
        <TestExecutionLogs />
        <FailureAnalysis />
      </div>
    </TestExecutionContext.Provider>
  );
};

export default App;
