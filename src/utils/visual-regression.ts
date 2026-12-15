/**
 * Visual Regression Testing Utility
 * AI-Ready visual comparison and screenshot management
 * Supports: Pixel-perfect comparison, AI-powered diff analysis
 */

import { Page, expect } from '@playwright/test';
import logger from './logger';
import * as fs from 'fs';
import * as path from 'path';

export class VisualRegression {
  private baselineDir: string;
  private actualDir: string;
  private diffDir: string;

  constructor(testName: string) {
    const sanitizedName = testName.replace(/[^a-z0-9]/gi, '_');
    this.baselineDir = path.join(process.cwd(), 'test-results/visual/baseline', sanitizedName);
    this.actualDir = path.join(process.cwd(), 'test-results/visual/actual', sanitizedName);
    this.diffDir = path.join(process.cwd(), 'test-results/visual/diff', sanitizedName);

    // Create directories if they don't exist
    [this.baselineDir, this.actualDir, this.diffDir].forEach(dir => {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    });
  }

  /**
   * Take full page screenshot and compare with baseline
   */
  async compareFullPage(page: Page, screenshotName: string, options: {
    threshold?: number;
    mask?: string[];
    updateBaseline?: boolean;
  } = {}) {
    const {
      threshold = 0.2,
      mask = [],
      updateBaseline = process.env.UPDATE_BASELINE === 'true',
    } = options;

    logger.info(`[VISUAL] Comparing full page: ${screenshotName}`);

    try {
      // Prepare masked elements
      const maskLocators = mask.map(selector => page.locator(selector));

      // Take screenshot
      await expect(page).toHaveScreenshot(`${screenshotName}.png`, {
        fullPage: true,
        threshold,
        maxDiffPixels: 100,
        animations: 'disabled',
        mask: maskLocators,
      });

      logger.info(`[VISUAL] ✅ Screenshot matches baseline: ${screenshotName}`);
      return { passed: true };
    } catch (error: any) {
      logger.error(`[VISUAL] ❌ Screenshot mismatch: ${screenshotName}`);
      logger.error(`[VISUAL] Error: ${error.message}`);
      
      if (updateBaseline) {
        logger.info(`[VISUAL] Updating baseline for: ${screenshotName}`);
      }
      
      return { passed: false, error: error.message };
    }
  }

  /**
   * Compare specific element screenshot
   */
  async compareElement(page: Page, selector: string, screenshotName: string, options: {
    threshold?: number;
  } = {}) {
    const { threshold = 0.2 } = options;

    logger.info(`[VISUAL] Comparing element: ${screenshotName}`);

    try {
      const element = page.locator(selector);
      
      await expect(element).toHaveScreenshot(`${screenshotName}.png`, {
        threshold,
        animations: 'disabled',
      });

      logger.info(`[VISUAL] ✅ Element matches baseline: ${screenshotName}`);
      return { passed: true };
    } catch (error: any) {
      logger.error(`[VISUAL] ❌ Element mismatch: ${screenshotName}`);
      return { passed: false, error: error.message };
    }
  }

  /**
   * Take screenshot for AI analysis
   * Captures full page with metadata for AI-powered comparison
   */
  async captureForAIAnalysis(page: Page, screenshotName: string, metadata: {
    testCase: string;
    description: string;
    expectedBehavior: string;
  }) {
    logger.info(`[VISUAL AI] Capturing for AI analysis: ${screenshotName}`);

    const screenshotPath = path.join(this.actualDir, `${screenshotName}.png`);
    const metadataPath = path.join(this.actualDir, `${screenshotName}_metadata.json`);

    // Take screenshot
    await page.screenshot({
      path: screenshotPath,
      fullPage: true,
    });

    // Save metadata for AI analysis
    const aiMetadata = {
      ...metadata,
      timestamp: new Date().toISOString(),
      url: page.url(),
      viewportSize: await page.viewportSize(),
      screenshotPath,
    };

    fs.writeFileSync(metadataPath, JSON.stringify(aiMetadata, null, 2));

    logger.info(`[VISUAL AI] Screenshot and metadata saved for AI analysis`);
    
    return {
      screenshotPath,
      metadataPath,
    };
  }

  /**
   * Compare with tolerance zones
   * Allows different thresholds for different page regions
   */
  async compareWithZones(page: Page, screenshotName: string, zones: Array<{
    selector: string;
    threshold: number;
  }>) {
    logger.info(`[VISUAL] Comparing with tolerance zones: ${screenshotName}`);

    const results = await Promise.all(
      zones.map(async (zone, index) => {
        const zoneName = `${screenshotName}_zone_${index}`;
        return this.compareElement(page, zone.selector, zoneName, {
          threshold: zone.threshold,
        });
      })
    );

    const allPassed = results.every(r => r.passed);

    if (allPassed) {
      logger.info(`[VISUAL] ✅ All zones passed: ${screenshotName}`);
    } else {
      logger.error(`[VISUAL] ❌ Some zones failed: ${screenshotName}`);
    }

    return {
      passed: allPassed,
      results,
    };
  }

  /**
   * Responsive screenshot comparison
   * Takes screenshots across different viewports
   */
  async compareResponsive(page: Page, screenshotName: string, viewports: Array<{
    width: number;
    height: number;
    name: string;
  }>) {
    logger.info(`[VISUAL] Responsive comparison: ${screenshotName}`);

    const results = await Promise.all(
      viewports.map(async (viewport) => {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await page.waitForLoadState('networkidle');

        const vpName = `${screenshotName}_${viewport.name}`;
        return this.compareFullPage(page, vpName);
      })
    );

    const allPassed = results.every(r => r.passed);

    logger.info(`[VISUAL] Responsive comparison ${allPassed ? 'passed' : 'failed'}`);

    return {
      passed: allPassed,
      results,
    };
  }

  /**
   * Generate visual diff report
   */
  generateDiffReport(testResults: Array<{
    name: string;
    passed: boolean;
    error?: string;
  }>) {
    const report = {
      timestamp: new Date().toISOString(),
      totalTests: testResults.length,
      passed: testResults.filter(r => r.passed).length,
      failed: testResults.filter(r => !r.passed).length,
      results: testResults,
    };

    const reportPath = path.join(this.diffDir, 'visual-report.json');
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));

    logger.info(`[VISUAL] Diff report generated: ${reportPath}`);

    return report;
  }

  /**
   * Clean up old screenshots (keep last N runs)
   */
  cleanupOldScreenshots(keepLast: number = 5) {
    const cleanDir = (dir: string) => {
      if (!fs.existsSync(dir)) return;

      const files = fs.readdirSync(dir)
        .map(file => ({
          name: file,
          time: fs.statSync(path.join(dir, file)).mtime.getTime(),
        }))
        .sort((a, b) => b.time - a.time);

      // Remove old files
      files.slice(keepLast).forEach(file => {
        fs.unlinkSync(path.join(dir, file.name));
      });

      logger.info(`[VISUAL] Cleaned up old screenshots in ${dir}, kept last ${keepLast}`);
    };

    cleanDir(this.actualDir);
    cleanDir(this.diffDir);
  }

  /**
   * Export screenshots for AI training
   * Prepares screenshots and metadata for AI model training
   */
  exportForAITraining(outputDir: string) {
    logger.info('[VISUAL AI] Exporting screenshots for AI training');

    const trainingDir = path.join(process.cwd(), outputDir);
    
    if (!fs.existsSync(trainingDir)) {
      fs.mkdirSync(trainingDir, { recursive: true });
    }

    // Copy all screenshots and metadata
    const files = fs.readdirSync(this.actualDir);
    
    files.forEach(file => {
      const src = path.join(this.actualDir, file);
      const dest = path.join(trainingDir, file);
      fs.copyFileSync(src, dest);
    });

    logger.info(`[VISUAL AI] Exported ${files.length} files to ${trainingDir}`);

    return {
      totalFiles: files.length,
      outputDir: trainingDir,
    };
  }
}

/**
 * Helper: Mask dynamic elements
 * Common elements to mask in Q2T application
 */
export const Q2TMaskSelectors = {
  timestamps: '[class*="timestamp"], [class*="time"]',
  notifications: '[class*="notification"], [class*="toast"]',
  avatars: '[class*="avatar"], [class*="userImage"]',
  tripNumbers: 'text=REQUEST #, text=TRIP #',
  dates: '[class*="date"]:has-text("ago")',
};

