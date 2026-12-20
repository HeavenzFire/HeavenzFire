'use strict';

(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.AzazelLifeFirstCore = api;
}(typeof window !== 'undefined' ? window : null, function () {
  const DECISION = Object.freeze({ DENY: -1, ABSTAIN: 0, ALLOW: 1 });
  const ACTIONS = Object.freeze(['resource.navigate']);
  const RESOURCE_URLS = Object.freeze([
    'https://www.cdc.gov/breast-cervical-cancer-screening/about/screenings.html',
    'https://findahealthcenter.hrsa.gov/',
    'https://211.org/get-help-0',
    'https://www.unitedway.org/ride-united',
    'https://www.cancer.org/support-programs-and-services/road-to-recovery.html',
    'https://www.hhs.texas.gov/providers/health-services-providers/breast-cervical-cancer-services-providers'
  ]);

  function decision(value, reasons, destination) {
    return Object.freeze({
      decision: value,
      label: value === 1 ? 'allow' : value === -1 ? 'deny' : 'abstain',
      destination: destination || null,
      reasons: Object.freeze([...new Set(reasons)].sort())
    });
  }

  function evaluateOutboundStep(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return decision(DECISION.DENY, ['invalid_input']);
    }
    const { action, destination, evidence, userApproved, containsPHI = false, payment = false } = input;
    if (containsPHI === true) return decision(DECISION.DENY, ['phi_outbound_prohibited'], destination);
    if (payment === true) return decision(DECISION.DENY, ['payment_disabled'], destination);
    if (typeof action !== 'string' || !action.trim() || !ACTIONS.includes(action)) {
      return decision(DECISION.DENY, ['action_not_allowlisted'], destination);
    }
    if (typeof destination !== 'string' || !RESOURCE_URLS.includes(destination)) {
      return decision(DECISION.DENY, ['destination_not_allowlisted']);
    }
    if (!evidence || typeof evidence !== 'object' || evidence.status !== 'verified'
        || !Array.isArray(evidence.refs) || evidence.refs.length === 0
        || evidence.refs.some(ref => typeof ref !== 'string' || !ref.trim())) {
      return decision(DECISION.ABSTAIN, ['resource_evidence_unverified'], destination);
    }
    if (userApproved !== true) return decision(DECISION.ABSTAIN, ['user_approval_required'], destination);
    return decision(DECISION.ALLOW, ['allowlisted_resource', 'evidence_verified', 'user_approved'], destination);
  }

  function localDateKey(date) {
    const value = date === undefined ? new Date() : date;
    if (!(value instanceof Date) || Number.isNaN(value.getTime())) throw new TypeError('date must be a valid Date');
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return year + '-' + month + '-' + day;
  }

  function addAwarenessDate(existing, date) {
    if (!Array.isArray(existing) || existing.some(value => typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))) {
      throw new TypeError('existing dates must be an array of YYYY-MM-DD strings');
    }
    return Object.freeze([...new Set([...existing, localDateKey(date)])].sort());
  }

  return Object.freeze({ ACTIONS, DECISION, RESOURCE_URLS, addAwarenessDate, evaluateOutboundStep, localDateKey });
}));
