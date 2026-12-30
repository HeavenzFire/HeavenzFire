# Unified Field — next slices ranked by Christmas impact

Attribution: Zachary Dakota Hulse, a.k.a. HeavenzFire.

This is a proposed work queue, not a claim that any item below is complete. Every implementation slice remains branch-only. The static proof page is already live on GitHub Pages via GitHub Actions (deployed 2026-12-23); this queue does not authorize another PR, merge, deployment, settings change, external endpoint, telemetry, contact, or spend.

## Priority order

1. **Independent proof-page verification — highest immediate value.**
   - A named independent technical reviewer fetches the exact branch HEAD and runs: node --test UnifiedField/AgentHive/online/proof.test.mjs
   - Also run: node UnifiedField/AgentHive/online/proof-verify.mjs
   - Record exact commit, Node version, pass/fail counts, and output.
   - Remaining unknown: browser rendering and assistive-technology behavior are not established by Node tests.

2. **Browser and accessibility review.**
   - Inspect keyboard-only navigation, screen-reader landmarks/table headers, contrast, zoom/reflow, and mobile narrow-width layout in a local browser.
   - The live hosted page is separate from this optional local browser review; use a local static file server only if the operator chooses.
   - Remaining unknown: cross-browser behavior until actually tested.

3. **TUF host audit and Ethernet state measurement.**
   - Zach runs the documented read-only audit on the actual host and preserves its output for independent review.
   - Do not infer host state from repository safeguards.
   - Remaining unknown: actual NIC, route, firewall, listener, and host posture until measured.

4. **Local-core boundary specification.**
   - Define a versioned, local-only contract between the static evidence artifact and the self-hosted core.
   - Threat-model authentication, authorization, replay, origin restrictions, and fail-closed behavior before writing an adapter.
   - Remaining unknown: local core is not connected; no runtime integration is claimed.

5. **Human approval and attestation identity.**
   - Specify signed approvals, key custody, revocation, independent verification, and recovery before treating an operator-entered approval ID as authenticated.
   - Keep owner authority explicit and human-controlled.
   - Remaining unknown: current approval fields are not identity proof.

6. **Egress and telemetry enforcement on the self-hosted side.**
   - Separate host and guest policies; define observable deny tests and recovery behavior.
   - Do not describe zero-egress as measured until tests run on the actual environment.
   - Remaining unknown: this proof page does not measure local egress or alter network configuration.

7. **Registry reconciliation and component integration.**
   - Review the separately verified registry feature branch as branch evidence only; do not represent it as merged main.
   - Resolve circular verifier warnings with a genuinely independent verifier before wiring more components.
   - Remaining unknown: full component connectivity and runtime operation.

## Evidence discipline

- Measured means a reproducible test or direct observation tied to an exact revision/environment.
- Claimed means design intent, planned behavior, or an unverified architectural statement.
- Abstain means the evidence is absent, incomplete, or not independently checked.
- No client, revenue, lives-saved, or families-served outcomes are asserted here. The static GitHub Pages deployment is a hosting fact, not a client deployment or impact claim.
