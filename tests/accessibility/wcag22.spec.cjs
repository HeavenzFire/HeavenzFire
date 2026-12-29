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

      const focusTargets = await page.locator(
        'a[href], button, input:not([type="hidden"]), select, textarea, summary, [contenteditable="true"], [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="tab"], [role="menuitem"], [role="switch"], [role="slider"], [role="spinbutton"], [tabindex]:not([tabindex="-1"])'
      ).evaluateAll((elements) => elements
        .filter((element) => {
          const style = getComputedStyle(element);
          return element.tabIndex >= 0 &&
            !element.disabled &&
            style.display !== 'none' &&
            style.visibility !== 'hidden' &&
            element.getClientRects().length > 0 &&
            !element.closest('[inert], [aria-hidden="true"]');
        })
        .map((element, index) => {
          element.setAttribute('data-a11y-focus-target', String(index));
          return String(index);
        }));

      const visited = new Set();
      for (let index = 0; index < Math.min(Math.max(focusTargets.length * 3, 12), 120); index += 1) {
        await page.keyboard.press('Tab');
        const activeTarget = await page.evaluate(() =>
          document.activeElement?.getAttribute('data-a11y-focus-target') ?? null
        );
        if (activeTarget !== null) visited.add(activeTarget);
        if (focusTargets.every((target) => visited.has(target))) break;
      }
      const unreachable = focusTargets.filter((target) => !visited.has(target));
      expect(unreachable, 'Every visible enabled interactive control must be reachable by Tab').toEqual([]);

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
