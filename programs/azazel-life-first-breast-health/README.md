# Azazel — Breast Health, Life First

**Status:** educational and navigation prototype; not a medical device or clinical service.

A calm, plain-language breast-health education and early-action navigator. It is designed to help someone notice a change, prepare to contact a clinician, and find possible low-cost care routes without turning personal health information into an outbound payload.

## Safety and intended use

- Education and preparation only. This module does not diagnose, recommend an individualized screening schedule, select tests, prescribe treatment, or claim a cure.
- A qualified clinician must review the content and approve any clinical reliance before deployment in a care setting. That review has **not** been completed here.
- A new or unusual breast change deserves prompt contact with a qualified health professional. Do not wait for a routine screening appointment to discuss a symptom.
- A screening test is not a diagnostic evaluation. A clinician can advise which next step is appropriate for the person's situation.
- No claim that this module saves lives is made. Such a claim would require a defined outcome, appropriate study design, independent review, and measured results.
- Not an emergency service. For a life-threatening emergency, call local emergency services.

## Privacy model

- The awareness log stores **dates only** in browser local storage. It does not store symptom answers, names, contact details, dates of birth, insurance information, or free-text notes.
- The log remains in the current browser profile on the current device unless the user clears browser storage. It is not encrypted by this module; use a private device and browser profile.
- No analytics, telemetry, cookies, server calls, third-party scripts, or remote storage are included.
- Outbound navigation is limited to the fixed official resource allowlist. Every outbound navigation passes the ternary gate and requires an explicit user click. No health answers are included in the navigation.
- PHI transmission is denied. Payment and purchase actions are denied. There is no payment integration.

## Ternary outbound gate

The pure policy function in `core.js` classifies each outbound step:

| Decision | Meaning | Enforcement |
|---|---|---|
| `+1` | Verified allow | Allow only an allowlisted resource, with evidence references and explicit user approval, and no PHI/payment |
| `0` | Abstain / hold | Missing or incomplete verification or approval; do not navigate |
| `-1` | Deny | Unknown destination/action, PHI payload, payment, or explicit denial; do not navigate |

A policy result is not proof that a destination is safe forever. Resource URLs and eligibility information must be re-reviewed. No automatic email, form submission, upload, booking, or call is performed.

## Run locally

Open `index.html` directly in a modern browser. No build step or dependencies are required.

Run the tests from the repository root:

```sh
node --test programs/azazel-life-first-breast-health/tests/core.test.cjs
```

The command exits nonzero if any test fails.

## Resource directory (United States)

- **CDC National Breast and Cervical Cancer Early Detection Program (NBCCEDP):** may provide free or low-cost breast screening and diagnostic services to people who meet program criteria. CDC's current page describes common eligibility factors, but state/territory program rules and availability vary. Call 1-800-232-4636 (CDC-INFO) or use the CDC locator: https://www.cdc.gov/breast-cervical-cancer-screening/about/screenings.html
- **HRSA health centers:** offer care on a sliding-fee scale based on ability to pay, whether or not someone has insurance. Ask whether the center offers or can refer for breast evaluation/mammography: https://findahealthcenter.hrsa.gov/
- **211:** ask about local health-care cost assistance and transportation to medical appointments. Availability varies by community: https://211.org/get-help-0
- **United Way Ride United:** possible free or low-cost rides to essential services in participating communities; availability and eligibility vary. Start with 211: https://www.unitedway.org/ride-united
- **American Cancer Society Road To Recovery:** free rides for eligible people traveling to cancer-related appointments where volunteers are available; call 1-800-227-2345 well ahead of the appointment: https://www.cancer.org/support-programs-and-services/road-to-recovery.html
- **Texas Breast and Cervical Cancer Services:** Texas-specific program information and provider resources; call 512-776-7796 (weekday office hours listed by Texas HHS): https://www.hhs.texas.gov/providers/health-services-providers/breast-cervical-cancer-services-providers

Sources checked for this prototype on 2026-12-19: CDC, HRSA, Texas HHS, United Way 211, United Way Ride United, and American Cancer Society. Confirm details directly with the program before relying on eligibility, funding, rides, or appointment availability.

## Attribution

Built by **Zachary Dakota Hulse, a.k.a. HeavenzFire**.

Life first. No diagnosis. No extraction. No payment.
