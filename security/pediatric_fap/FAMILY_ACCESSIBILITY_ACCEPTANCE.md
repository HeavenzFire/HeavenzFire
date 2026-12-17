# Family accessibility and experience — acceptance criteria

**Status:** requirements draft; no user testing or accessibility certification claimed.

## Core interaction requirements
- Full keyboard operation with visible focus and logical focus order.
- Semantic headings, labels, instructions, landmarks, and error associations.
- Screen-reader announcements for decision status, validation errors, and changes.
- No reliance on color, animation, shape, or sound alone to communicate urgency or status.
- Plain-language explanations of ALLOW, DENY, and ABSTAIN; never present ABSTAIN as rejection or approval.
- Clear distinction between hospital FAP navigation, clinical review, eligibility review, and nonpayment support.
- Responsive layouts, zoom/reflow support, low-bandwidth behavior, and no time pressure that blocks family access.
- Accessible document exports and printable status summaries.
- Language-access planning and qualified translation review before serving multilingual families.
- Privacy-preserving defaults; do not expose sensitive case details on shared screens or notifications.

## Safety-critical content
Emergency guidance must never imply that this service replaces emergency services, a treating clinician, or a hospital's own financial-assistance process. No automated diagnosis or clinical prioritization.

## Test matrix
Use synthetic cases to test keyboard-only completion, screen-reader labels, contrast, zoom/reflow, form errors, timeout recovery, status comprehension, low-bandwidth behavior, and accessible exports.

## Acceptance gate
Target WCAG 2.2 AA as a design/test benchmark; obtain an independent accessibility review and representative family usability testing before pilot. No accessibility conformance claim is made here.