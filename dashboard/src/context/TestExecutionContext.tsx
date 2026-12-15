import React, { createContext } from 'react';
import { useTestExecution } from '../hooks/useTestExecution';

export const TestExecutionContext = createContext<ReturnType<typeof useTestExecution> | null>(null);

