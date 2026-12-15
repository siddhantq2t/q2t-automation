/**
 * Performance Tracking Utility
 * Collects and analyzes performance metrics for Q2T automation
 * Tracks: API response times, page load times, UI interactions
 */

import { Page, Response } from '@playwright/test';
import logger from './logger';
import * as fs from 'fs';
import * as path from 'path';

export interface PerformanceMetrics {
  testName: string;
  timestamp: string;
  pageLoad?: {
    domContentLoaded: number;
    loadComplete: number;
    firstContentfulPaint?: number;
  };
  apiCalls: Array<{
    url: string;
    method: string;
    responseTime: number;
    status: number;
    size: number;
  }>;
  navigation?: {
    type: string;
    redirectCount: number;
    duration: number;
  };
  resources?: Array<{
    name: string;
    type: string;
    duration: number;
    size: number;
  }>;
  webVitals?: {
    LCP?: number; // Largest Contentful Paint
    FID?: number; // First Input Delay
    CLS?: number; // Cumulative Layout Shift
    TTFB?: number; // Time to First Byte
  };
}

export class PerformanceTracker {
  private metrics: PerformanceMetrics;
  private startTime: number;
  private apiCalls: Map<string, { startTime: number; url: string; method: string }>;

  constructor(testName: string) {
    this.metrics = {
      testName,
      timestamp: new Date().toISOString(),
      apiCalls: [],
    };
    this.startTime = Date.now();
    this.apiCalls = new Map();
  }

  /**
   * Track page load performance
   */
  async trackPageLoad(page: Page) {
    try {
      const performanceTiming = await page.evaluate(() => {
        const perfData = window.performance.timing;
        const navigationStart = perfData.navigationStart;
        
        return {
          domContentLoaded: perfData.domContentLoadedEventEnd - navigationStart,
          loadComplete: perfData.loadEventEnd - navigationStart,
          domInteractive: perfData.domInteractive - navigationStart,
          responseTime: perfData.responseEnd - perfData.requestStart,
        };
      });

      this.metrics.pageLoad = {
        domContentLoaded: performanceTiming.domContentLoaded,
        loadComplete: performanceTiming.loadComplete,
      };

      logger.info(`[PERFORMANCE] Page load: ${performanceTiming.loadComplete}ms`);
    } catch (error) {
      logger.warn(`[PERFORMANCE] Could not track page load: ${error}`);
    }
  }

  /**
   * Track API call performance
   */
  trackAPICall(response: Response) {
    const url = response.url();
    const method = response.request().method();
    const status = response.status();
    
    // Get response time from timing
    const timing = response.request().timing();
    const responseTime = timing ? timing.responseEnd - timing.requestStart : 0;
    
    // Get response size
    const headers = response.headers();
    const size = parseInt(headers['content-length'] || '0', 10);

    this.metrics.apiCalls.push({
      url,
      method,
      responseTime,
      status,
      size,
    });

    if (responseTime > 2000) {
      logger.warn(`[PERFORMANCE] Slow API call: ${method} ${url} - ${responseTime}ms`);
    }
  }

  /**
   * Track Web Vitals
   */
  async trackWebVitals(page: Page) {
    try {
      const vitals = await page.evaluate(() => {
        return new Promise<any>((resolve) => {
          if ('PerformanceObserver' in window) {
            const observer = new PerformanceObserver((list) => {
              const entries = list.getEntries();
              const vitals: any = {};
              
              entries.forEach((entry: any) => {
                if (entry.name === 'first-contentful-paint') {
                  vitals.FCP = entry.startTime;
                }
                if (entry.entryType === 'largest-contentful-paint') {
                  vitals.LCP = entry.startTime;
                }
                if (entry.entryType === 'layout-shift' && !entry.hadRecentInput) {
                  vitals.CLS = (vitals.CLS || 0) + entry.value;
                }
              });
              
              resolve(vitals);
            });
            
            observer.observe({ entryTypes: ['paint', 'largest-contentful-paint', 'layout-shift'] });
            
            // Resolve after 5 seconds if no entries
            setTimeout(() => resolve({}), 5000);
          } else {
            resolve({});
          }
        });
      });

      if (vitals && Object.keys(vitals).length > 0) {
        this.metrics.webVitals = vitals;
        logger.info(`[PERFORMANCE] Web Vitals collected`);
      }
    } catch (error) {
      logger.warn(`[PERFORMANCE] Could not track Web Vitals: ${error}`);
    }
  }

  /**
   * Track navigation performance
   */
  async trackNavigation(page: Page) {
    try {
      const navigation = await page.evaluate(() => {
        const perfNav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
        
        if (perfNav) {
          return {
            type: perfNav.type,
            redirectCount: perfNav.redirectCount,
            duration: perfNav.duration,
            domContentLoaded: perfNav.domContentLoadedEventEnd - perfNav.domContentLoadedEventStart,
            loadEventDuration: perfNav.loadEventEnd - perfNav.loadEventStart,
          };
        }
        
        return null;
      });

      if (navigation) {
        this.metrics.navigation = {
          type: navigation.type,
          redirectCount: navigation.redirectCount,
          duration: navigation.duration,
        };
      }
    } catch (error) {
      logger.warn(`[PERFORMANCE] Could not track navigation: ${error}`);
    }
  }

  /**
   * Track resource loading
   */
  async trackResources(page: Page) {
    try {
      const resources = await page.evaluate(() => {
        const resourceList = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
        
        return resourceList.slice(0, 20).map(resource => ({
          name: resource.name.split('/').pop() || resource.name,
          type: resource.initiatorType,
          duration: resource.duration,
          size: resource.transferSize || 0,
        }));
      });

      if (resources.length > 0) {
        this.metrics.resources = resources;
        
        // Log slow resources
        const slowResources = resources.filter(r => r.duration > 1000);
        if (slowResources.length > 0) {
          logger.warn(`[PERFORMANCE] Slow resources detected: ${slowResources.length}`);
        }
      }
    } catch (error) {
      logger.warn(`[PERFORMANCE] Could not track resources: ${error}`);
    }
  }

  /**
   * Get metrics summary
   */
  getSummary(): string {
    const apiAvgTime = this.metrics.apiCalls.length > 0
      ? this.metrics.apiCalls.reduce((sum, call) => sum + call.responseTime, 0) / this.metrics.apiCalls.length
      : 0;

    const slowAPIs = this.metrics.apiCalls.filter(call => call.responseTime > 2000);
    
    return `
Performance Summary for: ${this.metrics.testName}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Page Load:
  - DOM Content Loaded: ${this.metrics.pageLoad?.domContentLoaded || 'N/A'}ms
  - Load Complete: ${this.metrics.pageLoad?.loadComplete || 'N/A'}ms

API Calls:
  - Total: ${this.metrics.apiCalls.length}
  - Average Response Time: ${apiAvgTime.toFixed(2)}ms
  - Slow Calls (>2s): ${slowAPIs.length}

Web Vitals:
  - LCP: ${this.metrics.webVitals?.LCP?.toFixed(2) || 'N/A'}ms
  - CLS: ${this.metrics.webVitals?.CLS?.toFixed(4) || 'N/A'}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
    `.trim();
  }

  /**
   * Save metrics to file
   */
  saveMetrics() {
    try {
      const perfDir = path.join(process.cwd(), 'test-results/performance');
      
      if (!fs.existsSync(perfDir)) {
        fs.mkdirSync(perfDir, { recursive: true });
      }

      const filename = `${this.metrics.testName.replace(/[^a-z0-9]/gi, '_')}_${Date.now()}.json`;
      const filepath = path.join(perfDir, filename);
      
      fs.writeFileSync(filepath, JSON.stringify(this.metrics, null, 2));
      
      logger.info(`[PERFORMANCE] Metrics saved to: ${filename}`);
    } catch (error) {
      logger.error(`[PERFORMANCE] Error saving metrics: ${error}`);
    }
  }

  /**
   * Assert performance thresholds
   */
  assertThresholds(thresholds: {
    pageLoadMax?: number;
    apiResponseMax?: number;
    lcpMax?: number;
  }) {
    const violations: string[] = [];

    if (thresholds.pageLoadMax && this.metrics.pageLoad) {
      if (this.metrics.pageLoad.loadComplete > thresholds.pageLoadMax) {
        violations.push(`Page load time ${this.metrics.pageLoad.loadComplete}ms exceeds threshold ${thresholds.pageLoadMax}ms`);
      }
    }

    if (thresholds.apiResponseMax) {
      const slowAPIs = this.metrics.apiCalls.filter(call => call.responseTime > thresholds.apiResponseMax);
      if (slowAPIs.length > 0) {
        violations.push(`${slowAPIs.length} API calls exceeded ${thresholds.apiResponseMax}ms threshold`);
      }
    }

    if (thresholds.lcpMax && this.metrics.webVitals?.LCP) {
      if (this.metrics.webVitals.LCP > thresholds.lcpMax) {
        violations.push(`LCP ${this.metrics.webVitals.LCP}ms exceeds threshold ${thresholds.lcpMax}ms`);
      }
    }

    if (violations.length > 0) {
      logger.warn('[PERFORMANCE] Threshold violations:');
      violations.forEach(v => logger.warn(`  - ${v}`));
    }

    return violations;
  }
}

