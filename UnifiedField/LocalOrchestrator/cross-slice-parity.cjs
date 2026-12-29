'use strict';

const { migrateDocument } = require('./schema-migration.cjs');
const { stateHash, replay } = require('./replay-quarantine.cjs');
const { decisionFor } = require('./post-merge-canary/canary.cjs');

function runCrossSliceParity(options = {}) {
  const {
    legacyDocument,
    events,
    reducer,
    offlineEvents = events,
    onlineEvents = events,
    seed = 1,
    epochMs = 1700000000000,
    tickMs = 1,
    canaryGates = {
      smokePassed: true,
      healthPassed: true,
      errorBudgetRemaining: 0.95,
      minimumErrorBudgetRemaining: 0.2
    },
    auditLedger,
    quarantine,
    compactor
  } = options;

  if (!legacyDocument || typeof legacyDocument !== 'object') throw new TypeError('legacy_document_required');
  if (!Array.isArray(events) || !Array.isArray(offlineEvents) || !Array.isArray(onlineEvents)) throw new TypeError('parity_events_required');
  if (typeof reducer !== 'function') throw new TypeError('parity_reducer_required');
  if (!auditLedger || typeof auditLedger.append !== 'function' || typeof auditLedger.verify !== 'function') throw new TypeError('parity_audit_ledger_required');
  if (!quarantine || typeof quarantine.quarantine !== 'function') throw new TypeError('parity_quarantine_required');
  if (!compactor || typeof compactor.previewCompact !== 'function') throw new TypeError('parity_compactor_preview_required');

  const migration = migrateDocument(legacyDocument, { dryRun: true });
  const legacyHash = stateHash(legacyDocument.payload);
  const migratedHash = stateHash(migration.preview.payload);
  const migrationParity = legacyHash === migratedHash;

  const offline = replay({ events: offlineEvents, reducer, seed, epochMs, tickMs });
  const online = replay({ events: onlineEvents, reducer, seed, epochMs, tickMs });
  const offlineOnlineParity = offline.stateHash === online.stateHash;

  const canaryDecision = decisionFor(canaryGates);
  const repeatedCanaryDecision = decisionFor({ ...canaryGates });
  const canaryDeterministic = canaryDecision === repeatedCanaryDecision;

  const compactorPreview = compactor.previewCompact();
  const dryRunZeroMutation = compactorPreview.dryRun === true
    && compactorPreview.zeroMutation === true
    && compactorPreview.filesystemMutation === false;

  const mismatches = [];
  if (!migrationParity) mismatches.push({
    id: 'schema-migration',
    reason: 'migrated_legacy_state_hash_mismatch',
    expectedHash: legacyHash,
    actualHash: migratedHash
  });
  if (!offlineOnlineParity) mismatches.push({
    id: 'offline-online-replay',
    reason: 'offline_online_state_hash_mismatch',
    expectedHash: offline.stateHash,
    actualHash: online.stateHash
  });
  if (!canaryDeterministic) mismatches.push({
    id: 'canary-decision',
    reason: 'canary_decision_nondeterministic',
    expectedHash: stateHash({ decision: canaryDecision }),
    actualHash: stateHash({ decision: repeatedCanaryDecision })
  });
  if (!dryRunZeroMutation) mismatches.push({
    id: 'compactor-dry-run',
    reason: 'compactor_dry_run_mutation_contract_failed',
    expectedHash: stateHash({ dryRun: true, zeroMutation: true, filesystemMutation: false }),
    actualHash: stateHash({
      dryRun: compactorPreview.dryRun,
      zeroMutation: compactorPreview.zeroMutation,
      filesystemMutation: compactorPreview.filesystemMutation
    })
  });

  for (const mismatch of mismatches) {
    quarantine.quarantine({
      id: 'cross-slice-parity:' + mismatch.id,
      reason: mismatch.reason,
      expectedHash: mismatch.expectedHash,
      actualHash: mismatch.actualHash,
      metadata: { slice: mismatch.id }
    });
  }

  auditLedger.append({
    actor: 'parity-harness',
    action: 'parity.schema-migration',
    payload: { passed: migrationParity, legacyHash, migratedHash }
  });
  auditLedger.append({
    actor: 'parity-harness',
    action: 'parity.offline-online-replay',
    payload: { passed: offlineOnlineParity, offlineHash: offline.stateHash, onlineHash: online.stateHash }
  });
  auditLedger.append({
    actor: 'parity-harness',
    action: 'parity.canary-decision',
    payload: { passed: canaryDeterministic, decision: canaryDecision }
  });
  auditLedger.append({
    actor: 'parity-harness',
    action: 'parity.compactor-dry-run',
    payload: {
      passed: dryRunZeroMutation,
      entries: compactorPreview.entries,
      predictedDiskBytes: compactorPreview.predictedDiskBytes
    }
  });

  const auditChain = auditLedger.verify();
  const passed = mismatches.length === 0 && auditChain.valid === true;
  return Object.freeze({
    schema: 'heavenzfire.cross-slice-parity.v1',
    passed,
    migrationParity,
    legacyStateHash: legacyHash,
    migratedStateHash: migratedHash,
    offlineOnlineParity,
    offlineStateHash: offline.stateHash,
    onlineStateHash: online.stateHash,
    canaryDeterministic,
    canaryDecision,
    dryRunZeroMutation,
    compactorPreview,
    quarantinedMismatches: mismatches.map(item => item.id),
    auditChain: {
      valid: auditChain.valid,
      count: auditChain.count,
      head: auditChain.head,
      findings: auditChain.findings
    }
  });
}

module.exports = { runCrossSliceParity };
