import { useState, useCallback } from 'react';
import { TestConfig, TestRun } from '../types';

export const useTestExecution = () => {
  const [currentTestId, setCurrentTestId] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  const runTests = useCallback(async (config: TestConfig) => {
    try {
      setIsRunning(true);
      const response = await fetch('/api/test/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      });

      const data = await response.json();
      setCurrentTestId(data.testId);
      return data;
    } catch (error) {
      console.error('Error running tests:', error);
      throw error;
    } finally {
      setIsRunning(false);
    }
  }, []);

  const stopTest = useCallback(async (testId: string) => {
    try {
      const response = await fetch(`/api/test/stop/${testId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      const data = await response.json();
      if (data.success) {
        setCurrentTestId(null);
      }
      return data;
    } catch (error) {
      console.error('Error stopping test:', error);
      throw error;
    }
  }, []);

  const getTestStatus = useCallback(async (testId: string): Promise<TestRun | null> => {
    try {
      const response = await fetch(`/api/test/status/${testId}`);
      const data = await response.json();
      return data;
    } catch (error) {
      console.error('Error getting test status:', error);
      return null;
    }
  }, []);

  return {
    currentTestId,
    isRunning,
    runTests,
    stopTest,
    getTestStatus,
    setCurrentTestId,
  };
};

