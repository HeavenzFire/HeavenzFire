# FAA, airspace, and privacy compliance gate

Engineering checklist only; not legal advice or flight authorization. Requirements depend on aircraft, operation, location, airspace, and purpose. Confirm current rules with FAA sources before every real operation.

## Before any real-world operation
- Determine whether the operation is recreational under 49 U.S.C. 44809 or conducted under Part 107; do not assume the recreational exception applies to business, paid, or other non-recreational work.
- For Part 107 operations, verify remote-pilot certification, aircraft registration/marking where required, operating limitations, visual-line-of-sight requirements, and applicable waivers/authorizations.
- Check controlled-airspace authorization requirements and obtain authorization before operating in controlled airspace when required. This code's geofence is not an airspace authorization system.
- Check applicable Remote ID requirements and applicable exceptions.
- Check temporary flight restrictions, NOTAMs, local restrictions, protected sites, and emergency-response activity.
- Verify altitude, people/vehicle restrictions, night operations, operations over people, and moving-vehicle requirements applicable to the operation.
- Confirm site permission, local rules, insurance, weather, battery health, link-loss procedures, lost-aircraft plan, and any required visual observer.

## Privacy and data minimization
- Collect only telemetry needed for safety and the stated mission.
- Do not target, identify, track, or record people or private spaces absent a lawful, necessary, documented basis.
- Prefer on-device processing; do not transmit telemetry to third parties by default.
- Keep exact coordinates out of routine logs; use the redacted record helper.
- Encrypt retained mission data, restrict access, set a short retention period, and document deletion.
- Do not publish imagery or location data exposing homes, sensitive facilities, or bystanders without a lawful basis.

## Geofence limitations
The software geofence is a local route-boundary check only. It does not model controlled airspace, TFRs, terrain, obstacles, people, moving aircraft, GNSS error, wind drift, or regulatory authorization. Missing, stale, contradictory, or invalid safety data must inhibit operation and require human review.

## Official references (verify current editions)
- FAA Small UAS Rule (14 CFR Part 107): https://www.ecfr.gov/current/title-14/chapter-I/subchapter-F/part-107
- FAA Recreational Flyers: https://www.faa.gov/uas/recreational_flyers
- FAA Airspace authorizations: https://www.faa.gov/uas/getting_started/where_can_i_fly/airspace_authorizations
- FAA Remote ID: https://www.faa.gov/uas/getting_started/remote_id
- FAA B4UFLY: https://www.faa.gov/uas/getting_started/b4ufly

## Release gate
No physical flight-controller interface, arming, takeoff, or autonomous flight command may be added in this workstream. Any future physical integration requires separate design review, documented hazards/mitigations, hardware-in-the-loop testing, failsafe validation, and explicit Zach approval. Muse verification and Zach approval remain pending.
