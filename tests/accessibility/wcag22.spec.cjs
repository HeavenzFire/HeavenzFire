'use strict';

const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

const targets = (process.env.ACCESSIBILITY_TARGETS ||
  [
    '/desktop-browser/renderer/index.html',
    '/UnifiedField/AttentionGuard/popup.html',
    '/UnifiedField/BrowserBridge/panel.html',
    '/UnifiedField/AgentHive/online/proof.html'
  ].join(','))
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

test.describe('WCAG 2.2 AA — static application routes', () => {
  for (const target of targets) {
    test(`axe WCAG 2.2 AA: ${target}`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(target, { waitUntil: 'domcontentloaded' });
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();

      const summary = results.violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        help: violation.help,
        nodes: violation.nodes.map((node) => ({
          target: node.target,
          summary: node.failureSummary
        }))
      }));

      expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
    });

    test(`keyboard reachability and 320 CSS px reflow: ${target}`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(target, { waitUntil: 'domcontentloaded' });

      const interactiveCount = await page.locator(
        'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])'
      ).count();

      let reachedInteractive = interactiveCount === 0;
      for (let index = 0; index < Math.min(Math.max(interactiveCount * 2, 12), 80); index += 1) {
        await page.keyboard.press('Tab');
        const activeIsInteractive = await page.evaluate(() => {
          const element = document.activeElement;
          return Boolean(element && element.matches(
            'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])'
          ));
        });
        if (activeIsInteractive) reachedInteractive = true;
      }
      expect(reachedInteractive, 'Tab navigation should reach interactive controls').toBe(true);

      await page.setViewportSize({ width: 320, height: 900 });
      await page.waitForTimeout(100);
      const reflow = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        document: document.documentElement.scrollWidth,
        body: document.body ? document.body.scrollWidth : 0
      }));
      expect(
        reflow.document,
        `Horizontal overflow at 320 CSS px: ${JSON.stringify(reflow)}`
      ).toBeLessThanOrEqual(reflow.viewport);
      expect(
        reflow.body,
        `Body overflow at 320 CSS px: ${JSON.stringify(reflow)}`
      ).toBeLessThanOrEqual(reflow.viewport);
    });
  }
});
