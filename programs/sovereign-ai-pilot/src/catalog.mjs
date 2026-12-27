/**
 * Canonical public offer catalog. Prices intentionally remain unset until
 * Zach approves a price schedule. No offer is represented as purchasable.
 */
export const CATALOG_VERSION = '2026-12-13.1';
export const CURRENCY = 'USD';

export const catalog = Object.freeze([
  Object.freeze({
    id: 'sovereign-ai-pilot',
    name: 'Sovereign AI Pilot',
    family: 'Pilot',
    status: 'draft',
    pricingMode: 'quote',
    unitAmountCents: null,
    priceApproved: false,
    summary: 'A scoped, evidence-led pilot to assess and validate a locally governed AI workflow.',
    deliverables: Object.freeze([
      'Discovery and current-state inventory',
      'Threat, privacy, and data-flow review',
      'Bounded pilot plan with acceptance criteria',
      'Measured validation report and handoff'
    ]),
    exclusions: Object.freeze([
      'No certification or compliance claim',
      'No production deployment without a separately approved scope',
      'No data collection, advertising, or telemetry by this storefront'
    ])
  }),
  Object.freeze({
    id: 'great-work-reliability-audit',
    name: 'Great Work Reliability Audit',
    family: 'Great Work',
    status: 'draft',
    pricingMode: 'quote',
    unitAmountCents: null,
    priceApproved: false,
    summary: 'A bounded review of reliability risks, failure modes, and reproducible validation evidence.',
    deliverables: Object.freeze([
      'Scope and dependency map',
      'Failure-mode and recovery review',
      'Prioritized remediation register',
      'Reproducible test evidence'
    ]),
    exclusions: Object.freeze(['No guarantee of zero defects', 'No production changes without written approval'])
  }),
  Object.freeze({
    id: 'unified-mesh-offline-bridge',
    name: 'Unified Mesh Offline Bridge',
    family: 'Great Work',
    status: 'draft',
    pricingMode: 'quote',
    unitAmountCents: null,
    priceApproved: false,
    summary: 'A scoped design and integration engagement for user-controlled, offline-capable connectivity.',
    deliverables: Object.freeze([
      'Environment and threat-boundary assessment',
      'Local-first architecture proposal',
      'Connectivity and recovery test plan',
      'Operator handoff documentation'
    ]),
    exclusions: Object.freeze(['Hardware, hosting, and third-party fees excluded unless itemized', 'No always-on availability claim'])
  }),
  Object.freeze({
    id: 'system-resilience-testing',
    name: 'System Resilience Testing',
    family: 'Great Work',
    status: 'draft',
    pricingMode: 'quote',
    unitAmountCents: null,
    priceApproved: false,
    summary: 'A permissioned test engagement for recovery behavior, bottlenecks, and operational resilience.',
    deliverables: Object.freeze([
      'Written test scope and safety limits',
      'Controlled fault and load scenarios',
      'Observed latency, error, and recovery measurements',
      'Findings with reproduction steps'
    ]),
    exclusions: Object.freeze(['No destructive or external testing without explicit authorization', 'No uptime guarantee'])
  })
]);

export function getOffer(id) {
  return catalog.find((offer) => offer.id === id) ?? null;
}
