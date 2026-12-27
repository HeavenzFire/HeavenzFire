'use strict';
const crypto = require('node:crypto');

const CATEGORIES = new Set(['conflict','public_health','displacement','information_integrity','institutional_accountability','environment','community_safety','service_disruption']);
const SEVERITIES = new Set(['low','moderate','high','critical']);
const STATUSES = new Set(['unverified','corroborated','disputed','resolved']);

function cleanText(value, max = 500) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
function normalizeEvent(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('event_must_be_object');
  const category = cleanText(input.category, 64);
  const severity = cleanText(input.severity, 16);
  const status = cleanText(input.status || 'unverified', 16);
  const observedAt = new Date(input.observedAt);
  if (!CATEGORIES.has(category)) throw new Error('unsupported_category');
  if (!SEVERITIES.has(severity)) throw new Error('unsupported_severity');
  if (!STATUSES.has(status)) throw new Error('unsupported_status');
  if (!Number.isFinite(observedAt.getTime())) throw new Error('invalid_observedAt');
  const sourceUrl = cleanText(input.sourceUrl, 1000);
  if (!/^https:\/\//i.test(sourceUrl)) throw new Error('source_must_be_https');
  const summary = cleanText(input.summary, 500);
  if (summary.length < 12) throw new Error('summary_too_short');
  const record = {
    schemaVersion: 1,
    eventId: cleanText(input.eventId, 100) || crypto.randomUUID(),
    observedAt: observedAt.toISOString(),
    collectedAt: new Date().toISOString(),
    category, severity, status, region: cleanText(input.region, 100),
    summary, sourceUrl,
    sourcePublisher: cleanText(input.sourcePublisher, 120),
    confidence: ['low','medium','high'].includes(input.confidence) ? input.confidence : 'low',
    corroboratingSourceCount: Number.isInteger(input.corroboratingSourceCount) ? Math.max(0, Math.min(100, input.corroboratingSourceCount)) : 0,
    personalDataScreening: 'human_review_required',
    analystNotes: cleanText(input.analystNotes, 300)
  };
  if (!record.region || !record.sourcePublisher) throw new Error('region_and_sourcePublisher_required');
  return record;
}
function deescalationPlan(context = {}) {
  const urgency = SEVERITIES.has(context.severity) ? context.severity : 'moderate';
  const steps = [
    'Pause escalation: do not amplify unverified claims or publish identifying details.',
    'Check immediate safety and route urgent threats to appropriate local emergency or protective services.',
    'Separate verified facts, allegations, interpretations, and unknowns.',
    'Use a neutral, non-accusatory summary and offer a safe channel for correction.',
    'Identify a proportionate, reversible intervention and a responsible human reviewer.',
    'Record the outcome, unresolved risks, and next review time.'
  ];
  if (urgency === 'critical') steps.splice(1, 0, 'Prioritize immediate life safety; contact emergency responders when there is imminent danger.');
  return {version:1, urgency, steps, prohibited: ['doxxing','retaliation','vigilantism','unverified attribution','automated public accusations'], humanReviewRequired:true};
}
function plainLanguageSummary(event) {
  const e = normalizeEvent(event);
  return {
    language: 'undetermined',
    text: e.summary,
    metadata: {category:e.category, severity:e.severity, status:e.status, confidence:e.confidence},
    translationStatus: 'source_language_preserved_no_machine_translation_performed'
  };
}
function continuityHandoff(state = {}) {
  return {
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    project: 'HeavenzFire Public-Interest Resilience',
    objective: cleanText(state.objective || 'Protect people, reduce harm, support de-escalation, improve accessibility, and preserve verified knowledge.', 500),
    currentStatus: cleanText(state.currentStatus || 'prototype_scaffold', 100),
    declaredCapabilities: Array.isArray(state.declaredCapabilities) ? state.declaredCapabilities.map(x=>cleanText(x,160)).filter(Boolean).slice(0,30) : [],
    openRisks: Array.isArray(state.openRisks) ? state.openRisks.map(x=>cleanText(x,200)).filter(Boolean).slice(0,30) : [],
    nextActions: Array.isArray(state.nextActions) ? state.nextActions.map(x=>cleanText(x,200)).filter(Boolean).slice(0,20) : [],
    governance: {humanReviewRequired:true, sourceProvenanceRequired:true, preserveOriginalRecords:true, no_supernatural_causation_claims:true, no_targeting_or_retaliation:true}
  };
}
module.exports = { normalizeEvent, deescalationPlan, plainLanguageSummary, continuityHandoff, CATEGORIES, SEVERITIES, STATUSES };
