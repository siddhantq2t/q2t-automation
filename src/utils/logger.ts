/**
 * Custom Logger Utility
 * Provides structured logging for test execution with rotation and retention
 */

import winston from 'winston';
import DailyRotateFile from 'winston-daily-rotate-file';
import path from 'path';
import fs from 'fs';

const logDir = 'logs';

// Ensure log directory exists
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

// Log retention configuration
const MAX_LOG_SIZE = process.env.MAX_LOG_SIZE || '20m'; // Max size per log file
const MAX_LOG_FILES = process.env.MAX_LOG_FILES || '14'; // Keep 14 days of logs

// Daily rotate file transport configuration
const dailyRotateFileConfig = {
  datePattern: 'YYYY-MM-DD',
  maxSize: MAX_LOG_SIZE,
  maxFiles: MAX_LOG_FILES,
  zippedArchive: true, // Compress old logs
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true }),
    winston.format.splat(),
    winston.format.json()
  ),
};

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true }),
    winston.format.splat(),
    winston.format.json()
  ),
  defaultMeta: { 
    service: 'q2t-automation',
    environment: process.env.ENV || 'staging'
  },
  transports: [
    // Write all logs to console
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.printf(
          (info) => `${info.timestamp} [${info.level}]: ${info.message}`
        )
      ),
    }),
    
    // Daily rotating error log
    new DailyRotateFile({
      ...dailyRotateFileConfig,
      filename: path.join(logDir, 'error-%DATE%.log'),
      level: 'error',
      datePattern: 'YYYY-MM-DD',
    }),
    
    // Daily rotating combined log
    new DailyRotateFile({
      ...dailyRotateFileConfig,
      filename: path.join(logDir, 'combined-%DATE%.log'),
      datePattern: 'YYYY-MM-DD',
    }),
  ],
});

// Handle log rotation events
logger.on('rotate', (oldFilename: string, newFilename: string) => {
  console.log(`[LOGGER] Log rotated: ${oldFilename} -> ${newFilename}`);
});

export default logger;

