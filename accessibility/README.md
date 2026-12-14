# Q19 Accessibility Pack

**Status:** implementation starter; integration and independent verification pending.  
**Target:** Sophia / OASIS dashboards and IoT operator dashboards.  
**Baseline:** WCAG 2.2 Level AA, with stricter operational requirements where noted.

## Design contract

- Semantic HTML first: landmarks, headings, lists, native buttons, links, and form controls.
- Every interactive control has an accessible name and visible keyboard focus.
- Keyboard operation must not require a pointer; provide a skip link and predictable focus order.
- Status updates use restrained live regions; urgent alerts use assertive announcements only when necessary.
- Text and meaningful UI boundaries meet WCAG contrast requirements; do not encode state by color alone.
- Support 200% text zoom and narrow reflow without loss of information or functionality.
- Respect `prefers-reduced-motion`; avoid flashing content and time limits where avoidable.
- Voice features are optional, user-initiated, and have equivalent keyboard and screen-reader operation.
- No analytics, telemetry, remote fonts, third-party scripts, or automatic microphone activation.

## Voice and privacy boundary

The included sample offers optional speech output using the browser's `speechSynthesis` API after an explicit user action. Voice input is intentionally not enabled by default. Browser speech-recognition implementations may send audio to remote services; do not enable one until the deployment has a documented local-only engine, explicit consent, a visible listening state, a stop control, and a keyboard-accessible fallback.

## Integration checklist

For each Sophia/OASIS/IoT route and each modal, table, chart, form, and alert:

1. Add a descriptive page title, one clear H1, and named main/navigation landmarks.
2. Ensure every control is keyboard reachable, operable, and has a visible focus indicator.
3. Use labels and instructions in text; associate errors with fields and announce dynamic updates.
4. Provide data-table alternatives or concise textual summaries for charts and topology visualizations.
5. Give icon-only controls accessible names; hide decorative icons from assistive technology.
6. Ensure dialogs trap focus while open, close with Escape where appropriate, and restore focus to the opener.
7. Keep IoT alarm severity available as text and programmatically exposed state, not color alone.
8. Verify at 200% zoom, 320 CSS px viewport width, high contrast/forced-colors, and reduced motion.
9. Test with keyboard only and at least one screen reader on each supported platform.
10. Record browser, OS, assistive technology, test route, result, and defects in the evidence ledger.

## Acceptance gates

- Automated checks are necessary but never sufficient for WCAG conformance.
- No critical keyboard trap, inaccessible alarm, unlabeled control, or focus loss may ship.
- Manual screen-reader and voice workflow checks are mandatory before release.
- WCAG conformance claims require a complete, scoped audit; this starter pack alone is not certification.

## Run the contract tests

From repository root:

```sh
node --test accessibility/tests/accessibility-contract.test.mjs
```

No dependencies or network access are required.
