# Accessibility verification — WCAG 2.2 AA

## Automated gate

The manually dispatched GitHub Actions workflow `.github/workflows/accessibility-wcag22.yml` runs Chromium checks against the four currently inventoried static entry points:

- `desktop-browser/renderer/index.html`
- `UnifiedField/AttentionGuard/popup.html`
- `UnifiedField/BrowserBridge/panel.html`
- `UnifiedField/AgentHive/online/proof.html`

For each route, the browser suite:
1. Runs axe-core against WCAG 2.0 A/AA, WCAG 2.1 A/AA, and WCAG 2.2 AA tags. Any reported violation fails the test; exceptions require a reviewed, documented justification rather than a blanket suppression.
2. Exercises Tab navigation and requires every visible, enabled interactive element in the supported selector set to be reached.
3. Checks document and body horizontal overflow at a 320 CSS-pixel viewport.

The test server binds only to loopback. Dependencies are installed ephemerally in the CI job; no application dependency manifest is changed. The workflow is `workflow_dispatch` only so it does not silently consume Actions minutes on every push.

## Required human verification before claiming WCAG 2.2 AA

Automated checks are a screening gate, not proof of conformance. Complete and retain a dated, route-by-route record for:

- **Keyboard only:** complete primary and error-recovery workflows; logical focus order; visible focus; no keyboard trap; Enter/Space activation; Escape behavior; dialog focus entry and restoration; skip navigation where needed.
- **Screen readers:** NVDA with Firefox and Chromium on Windows; VoiceOver with Safari on macOS (and iOS where the mobile experience is supported). Verify page title, landmarks, heading hierarchy, accessible names/roles/states, form instructions and errors, status/live-region announcements, and dynamic updates.
- **Reflow and zoom:** 320 CSS-pixel width and 400% zoom equivalent at a 1280 CSS-pixel baseline; no loss of content or functionality and no two-dimensional scrolling except content that inherently requires it. Also check text resize and text-spacing overrides.
- **WCAG 2.2 interaction criteria:** manually review dragging alternatives, target size and exceptions, focus not obscured, consistent help, redundant entry, and accessible authentication.
- **Assistive technology combinations:** record browser, OS, screen-reader version, test date, route, steps, observed output, pass/fail, and evidence reference.

## Release decision

Do not label the product conformant or enterprise-ready solely because axe and browser tests pass. The release evidence must include the complete route inventory, automated run and artifact, human keyboard and screen-reader records, reflow/zoom results, reviewed exceptions, and independent verification. Any untested route or unsupported assistive-technology combination remains an explicit coverage gap.

## Local run

From the repository root, install the ephemeral test dependencies and Chromium, then run:

```sh
npm install --no-save --package-lock=false --no-audit --no-fund @playwright/test @axe-core/playwright
npx playwright install chromium
npx playwright test --config=tests/accessibility/playwright.config.cjs
```

Set `ACCESSIBILITY_TARGETS` to a comma-separated list of root-relative paths to extend or narrow the route inventory. Keep test targets on the local static server; do not point this suite at production or third-party hosts.
