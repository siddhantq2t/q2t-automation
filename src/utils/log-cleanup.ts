/**
 * Log Cleanup Utility
 * Manages log retention and cleanup for test run logs and test artifacts
 */

import fs from 'fs';
import path from 'path';

// Configuration
const MAX_TEST_RUN_LOGS = parseInt(process.env.MAX_TEST_RUN_LOGS || '15'); // Keep last 15 test run logs
const MAX_TEST_RUN_LOG_AGE_DAYS = parseInt(process.env.MAX_TEST_RUN_LOG_AGE_DAYS || '30'); // Delete logs older than 30 days
const MAX_TEST_ARTIFACTS_AGE_DAYS = parseInt(process.env.MAX_TEST_ARTIFACTS_AGE_DAYS || '7'); // Delete artifacts older than 7 days
const MAX_TEST_ARTIFACTS_SIZE_MB = parseInt(process.env.MAX_TEST_ARTIFACTS_SIZE_MB || '500'); // Max 500MB total artifacts
const TEST_RUN_LOG_DIR = path.join(process.cwd(), 'logs', 'test-runs');
const TEST_RESULTS_DIR = path.join(process.cwd(), 'test-results');

/**
 * Clean up old test run logs based on count and age
 */
export function cleanupTestRunLogs(): void {
  try {
    if (!fs.existsSync(TEST_RUN_LOG_DIR)) {
      return;
    }

    const files = fs.readdirSync(TEST_RUN_LOG_DIR)
      .filter(f => f.endsWith('.log'))
      .map(f => {
        const filePath = path.join(TEST_RUN_LOG_DIR, f);
        const stats = fs.statSync(filePath);
        return {
          name: f,
          path: filePath,
          modified: stats.mtime,
          size: stats.size,
        };
      })
      .sort((a, b) => b.modified.getTime() - a.modified.getTime()); // Newest first

    const now = new Date();
    const maxAge = MAX_TEST_RUN_LOG_AGE_DAYS * 24 * 60 * 60 * 1000; // Convert days to milliseconds

    let deletedCount = 0;
    let deletedSize = 0;

    // Delete logs older than MAX_TEST_RUN_LOG_AGE_DAYS
    files.forEach(file => {
      const age = now.getTime() - file.modified.getTime();
      if (age > maxAge) {
        try {
          fs.unlinkSync(file.path);
          deletedCount++;
          deletedSize += file.size;
        } catch (error) {
          console.error(`[LOG_CLEANUP] Failed to delete ${file.name}:`, error);
        }
      }
    });

    // If still more than MAX_TEST_RUN_LOGS, delete oldest ones
    // Re-read directory to get remaining files after age-based deletion
    const remainingFiles = fs.existsSync(TEST_RUN_LOG_DIR)
      ? fs.readdirSync(TEST_RUN_LOG_DIR)
          .filter(f => f.endsWith('.log'))
          .map(f => {
            const filePath = path.join(TEST_RUN_LOG_DIR, f);
            const stats = fs.statSync(filePath);
            return {
              name: f,
              path: filePath,
              modified: stats.mtime,
              size: stats.size,
            };
          })
          .sort((a, b) => b.modified.getTime() - a.modified.getTime()) // Newest first
      : [];

    if (remainingFiles.length > MAX_TEST_RUN_LOGS) {
      const filesToDelete = remainingFiles.slice(MAX_TEST_RUN_LOGS);
      filesToDelete.forEach(file => {
        try {
          fs.unlinkSync(file.path);
          deletedCount++;
          deletedSize += file.size;
        } catch (error) {
          console.error(`[LOG_CLEANUP] Failed to delete ${file.name}:`, error);
        }
      });
    }

    if (deletedCount > 0) {
      const sizeMB = (deletedSize / (1024 * 1024)).toFixed(2);
      console.log(`[LOG_CLEANUP] Cleaned up ${deletedCount} old test run logs (${sizeMB} MB freed)`);
    }
  } catch (error) {
    console.error('[LOG_CLEANUP] Error during log cleanup:', error);
  }
}

/**
 * Clean up old test artifacts (videos, screenshots, traces)
 */
export function cleanupTestArtifacts(): void {
  try {
    if (!fs.existsSync(TEST_RESULTS_DIR)) {
      return;
    }

    const now = new Date();
    const maxAge = MAX_TEST_ARTIFACTS_AGE_DAYS * 24 * 60 * 60 * 1000; // Convert days to milliseconds
    const maxSizeBytes = MAX_TEST_ARTIFACTS_SIZE_MB * 1024 * 1024; // Convert MB to bytes

    let deletedCount = 0;
    let deletedSize = 0;

    // Find all artifact files
    const artifactExtensions = ['.webm', '.png', '.jpg', '.jpeg', '.zip', '.trace'];
    const artifactFiles: Array<{ path: string; size: number; modified: Date }> = [];

    const scanDirectory = (dir: string): void => {
      if (!fs.existsSync(dir)) return;
      
      const items = fs.readdirSync(dir);
      items.forEach(item => {
        const itemPath = path.join(dir, item);
        try {
          const stats = fs.statSync(itemPath);
          if (stats.isDirectory()) {
            scanDirectory(itemPath);
          } else if (stats.isFile()) {
            const ext = path.extname(item).toLowerCase();
            if (artifactExtensions.includes(ext)) {
              artifactFiles.push({
                path: itemPath,
                size: stats.size,
                modified: stats.mtime,
              });
            }
          }
        } catch (error) {
          // Ignore errors (file might be deleted)
        }
      });
    };

    // Scan all subdirectories
    ['videos', 'screenshots', 'traces', 'attachments'].forEach(subDir => {
      const subDirPath = path.join(TEST_RESULTS_DIR, subDir);
      scanDirectory(subDirPath);
    });

    // Delete files older than MAX_TEST_ARTIFACTS_AGE_DAYS
    artifactFiles.forEach(file => {
      const age = now.getTime() - file.modified.getTime();
      if (age > maxAge) {
        try {
          fs.unlinkSync(file.path);
          deletedCount++;
          deletedSize += file.size;
        } catch (error) {
          console.error(`[ARTIFACT_CLEANUP] Failed to delete ${file.path}:`, error);
        }
      }
    });

    // If total size exceeds limit, delete oldest files
    const remainingFiles = artifactFiles
      .filter(file => fs.existsSync(file.path))
      .sort((a, b) => a.modified.getTime() - b.modified.getTime()); // Oldest first

    let totalSize = remainingFiles.reduce((sum, file) => sum + file.size, 0);

    if (totalSize > maxSizeBytes) {
      for (const file of remainingFiles) {
        if (totalSize <= maxSizeBytes) break;
        try {
          if (fs.existsSync(file.path)) {
            fs.unlinkSync(file.path);
            deletedCount++;
            deletedSize += file.size;
            totalSize -= file.size;
          }
        } catch (error) {
          console.error(`[ARTIFACT_CLEANUP] Failed to delete ${file.path}:`, error);
        }
      }
    }

    // Clean up empty directories
    ['videos', 'screenshots', 'traces', 'attachments'].forEach(subDir => {
      const subDirPath = path.join(TEST_RESULTS_DIR, subDir);
      try {
        if (fs.existsSync(subDirPath)) {
          const items = fs.readdirSync(subDirPath);
          if (items.length === 0) {
            fs.rmdirSync(subDirPath);
          }
        }
      } catch (error) {
        // Ignore errors
      }
    });

    if (deletedCount > 0) {
      const sizeMB = (deletedSize / (1024 * 1024)).toFixed(2);
      console.log(`[ARTIFACT_CLEANUP] Cleaned up ${deletedCount} test artifacts (${sizeMB} MB freed)`);
    }
  } catch (error) {
    console.error('[ARTIFACT_CLEANUP] Error during artifact cleanup:', error);
  }
}

/**
 * Get log statistics
 */
export function getLogStats(): {
  testRunLogs: number;
  testRunLogsSize: number;
  totalLogsSize: number;
  testArtifacts: number;
  testArtifactsSize: number;
} {
  try {
    let testRunLogs = 0;
    let testRunLogsSize = 0;

    if (fs.existsSync(TEST_RUN_LOG_DIR)) {
      const files = fs.readdirSync(TEST_RUN_LOG_DIR)
        .filter(f => f.endsWith('.log'));
      
      testRunLogs = files.length;
      
      files.forEach(f => {
        const filePath = path.join(TEST_RUN_LOG_DIR, f);
        try {
          const stats = fs.statSync(filePath);
          testRunLogsSize += stats.size;
        } catch (error) {
          // Ignore errors
        }
      });
    }

    // Calculate total logs directory size
    let totalLogsSize = testRunLogsSize;
    const logDir = path.join(process.cwd(), 'logs');
    if (fs.existsSync(logDir)) {
      const files = fs.readdirSync(logDir);
      files.forEach(f => {
        const filePath = path.join(logDir, f);
        try {
          const stats = fs.statSync(filePath);
          if (stats.isFile() && !filePath.includes('test-runs')) {
            totalLogsSize += stats.size;
          }
        } catch (error) {
          // Ignore errors
        }
      });
    }

    // Calculate test artifacts size
    let testArtifacts = 0;
    let testArtifactsSize = 0;
    const artifactExtensions = ['.webm', '.png', '.jpg', '.jpeg', '.zip', '.trace'];

    if (fs.existsSync(TEST_RESULTS_DIR)) {
      const scanDirectory = (dir: string): void => {
        if (!fs.existsSync(dir)) return;
        
        const items = fs.readdirSync(dir);
        items.forEach(item => {
          const itemPath = path.join(dir, item);
          try {
            const stats = fs.statSync(itemPath);
            if (stats.isDirectory()) {
              scanDirectory(itemPath);
            } else if (stats.isFile()) {
              const ext = path.extname(item).toLowerCase();
              if (artifactExtensions.includes(ext)) {
                testArtifacts++;
                testArtifactsSize += stats.size;
              }
            }
          } catch (error) {
            // Ignore errors
          }
        });
      };

      ['videos', 'screenshots', 'traces', 'attachments'].forEach(subDir => {
        const subDirPath = path.join(TEST_RESULTS_DIR, subDir);
        scanDirectory(subDirPath);
      });
    }

    return {
      testRunLogs,
      testRunLogsSize,
      totalLogsSize,
      testArtifacts,
      testArtifactsSize,
    };
  } catch (error) {
    console.error('[LOG_CLEANUP] Error getting log stats:', error);
    return {
      testRunLogs: 0,
      testRunLogsSize: 0,
      totalLogsSize: 0,
      testArtifacts: 0,
      testArtifactsSize: 0,
    };
  }
}

