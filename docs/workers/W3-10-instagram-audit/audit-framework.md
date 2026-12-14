# W3-10 Instagram Audit Framework

## 1. Purpose and scope

Produce reproducible, evidence-backed assessments of two distinct presences:
- **Zach:** founder/steward, HeavenzFire mission, engineering, research, service, and accountability.
- **Sophia:** transparently identified AI-assisted/AI-generated creative persona, demonstrations, education, and visual storytelling.

The audit does not assert that Sophia is a human person or possesses independent lived experience. Photorealistic AI-generated depictions must be labeled where platform policy or context requires disclosure. Do not treat a reference photo as permission to impersonate or misrepresent a real person.

## 2. Evidence boundary

Allowed:
- Publicly viewable profile fields, posts, captions, highlights, and public account-status information voluntarily supplied by the owner.
- Owner-exported Insights, screenshots, and analytics files, with reporting window and provenance.
- Owner-authored media and assets with documented rights.

Excluded:
- Credentials, session cookies, access tokens, recovery codes, private messages, private profiles, non-owner personal data, and authenticated scraping.
- Contacting, following, unfollowing, liking, commenting, messaging, publishing, or automated engagement.
- Purchased followers, engagement, views, or verification.
- Any attempt to bypass platform limits, restrictions, or access controls.

The collector is a human account owner using native platform surfaces or an owner-provided export. This repository code is offline-only and has no Instagram network client.

## 3. Profile audit (15 points)

Assess identity clarity, profile purpose, biography, profile image, link safety, category, highlights, pinned posts, discoverability, and account-status evidence. Record each field as observed, absent, or not available; do not infer private account settings.

## 4. Content strategy (15 points)

Five content pillars:
1. Mission and humanitarian service.
2. Engineering and innovation.
3. Sophia and creative intelligence.
4. Education and research.
5. Accountability and measured progress.

Initial allocation hypothesis: 20%, 25%, 20%, 20%, 15% respectively. This is an experiment, not an algorithm rule. Each content record carries a content ID, owner, pillar, provenance/rights, asset reference, caption, accessibility description, disclosure classification, publication status, and measurement window.

## 5. Visual identity (15 points)

Use an owner-approved canonical Sophia reference asset and record its immutable identifier, version, source, rights, and derivatives. Assess facial consistency, photorealism, lighting/composition, color consistency, anatomy/proportions, and AI disclosure/provenance. A similarity score is a quality signal, never proof of identity. Do not synthesize a replacement reference or fabricate historical source artwork.

Suggested visual subscore: facial consistency 25%, photorealism 20%, lighting/composition 15%, color consistency 15%, anatomy/proportions 15%, disclosure/provenance 10%. Mandatory provenance/disclosure failures block approval regardless of numeric score.

## 6. Metrics (15 points)

Prefer native Insights or owner-supplied exports. Preserve metric definitions, units, reporting window, content format, sample size, and source. Do not mix views with unique reach or compare unlike formats/publication ages.

- Save rate = saves / accounts reached × 100.
- Share rate = shares / accounts reached × 100.
- Profile-to-follow conversion = attributed follows / profile visits × 100.
- Net growth rate = (new follows − unfollows) / starting followers × 100.
- Completion rate = completed plays / eligible starts × 100.

A zero or missing denominator yields an invalid/unknown metric, not zero percent. Prioritize saves, shares, meaningful comments, non-follower reach, qualified profile visits, and returning audience when measurable. Likes and follower totals are secondary context, not standalone success.

## 7. Cadence experiment (10 points)

Initial sustainable 30-day hypothesis: two Reels weekly, one carousel weekly, Stories on two to four days weekly, zero or one static post weekly, and one monthly review. Do not publish to satisfy a quota. Review comparable cohorts at 24 hours, 72 hours, 7 days, and 30 days. Change one major variable per experiment and preserve the baseline.

## 8. Authenticity, platform health, and privacy (25 points combined)

Authenticity/originality (10): document rights, source files, meaningful transformation, accurate claims, and disclosure.

Safety/privacy (15): least data, local-first storage, redaction, retention limits, no credentials, no third-party tracking pixels, no external upload without explicit approval, and human review for externally visible changes.

Do not diagnose "shadowban" from reach decline. Separate (a) explicit account/content restrictions, (b) recommendation eligibility notices, (c) normal distribution variance, and (d) unexplained anomalies. Record evidence and uncertainty. Avoid purchased engagement, repetitive spam, unofficial automation, coordinated engagement manipulation, copyright infringement, misleading metadata, and evasion of restrictions. A post being allowed to remain online does not imply recommendation eligibility.

## 9. Scoring (100 points)

| Dimension | Points |
|---|---:|
| Profile completeness | 15 |
| Content strategy | 15 |
| Visual identity | 15 |
| Performance measurement | 15 |
| Publishing discipline | 10 |
| Authenticity and originality | 10 |
| Safety and privacy | 15 |
| OASIS/ledger integration | 5 |
| **Total** | **100** |

Bands: 95–100 excellent; 85–94 production-ready; 70–84 needs improvement; 50–69 high risk; 0–49 unacceptable. Scores are descriptive, not platform rankings.

Critical override: exposed credentials, unauthorized access, unresolved impersonation, materially misleading AI identity presentation, purchased/automated engagement, missing essential asset rights, or critical privacy exposure block approval regardless of score.

## 10. Fractal model

- Quantum: atomic observation (field, media asset, metric, notice).
- Nano: post, Story, Reel, highlight, profile field, or asset.
- Micro: content pillar, campaign, series, or weekly cohort.
- Cell: complete Zach or Sophia account.
- Macro: cross-account HeavenzFire/OASIS view.

All scales share provenance, safety, uncertainty, metric definitions, and scoring rules. Aggregate counts and numerators/denominators; never take an unweighted average of percentages. Preserve dissent and source links. Child workers cannot modify parent evidence or authorize publication.

## 11. OASIS and ledger integration

Proposed read-only event types: instagram.audit.started, instagram.profile.observed, instagram.content.observed, instagram.metrics.recorded, instagram.visual_identity.checked, instagram.safety.flagged, instagram.recommendation_eligibility.observed, instagram.audit.scored, instagram.audit.completed, instagram.audit.approved, instagram.audit.rejected, instagram.audit.corrected.

Use schema at schemas/instagram-audit-event.schema.json. Event hashes are SHA-256 over canonical UTF-8 JSON with the integrity.event_hash field omitted. Corrections append new events; never overwrite historical evidence. This contract is a proposed adapter boundary, not proof of an existing production ledger integration.

## 12. Review and release gates

GPT authors and tests the branch. Muse independently verifies implementation, privacy boundaries, schema, and evidence. Zach explicitly approves. No publication, account modification, merge, or main-branch write is authorized by this worker.
