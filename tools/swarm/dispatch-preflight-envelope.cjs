'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');

const SCHEMA = 'heavenzfire.dispatch-preflight-envelope.v1';
const EXIT = Object.freeze({ GO: 0, HOLD: 1, FAIL: 2, USAGE: 4, OPERATIONAL: 5 });
const COHORT = Object.freeze({ dots: 10000, waves: 10, shards: 100, dotsPerShard: 100 });
const REQUIRED = Object.freeze({
  readiness: 'PASS',
  attestation: 'PASS',
  actionPlan: 'READY',
  queue: 'VALID',
  cascade: 'COMPLETE',
  sweep: 'PASS'
});
const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function digest(value) {
  return crypto.createHash('sha256').update(canonical(value), 'utf8').digest('hex');
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function createDispatchPreflightEnvelope(input = {}) {
  const errors = [];
  const holds = [];
  if (!isRecord(input)) {
    errors.push('input_must_be_an_object');
    return report('FAIL', errors, holds, null, []);
  }

  const requestId = typeof input.requestId === 'string' ? input.requestId.trim() : '';
  const commitSha = typeof input.commitSha === 'string' ? input.commitSha : '';
  if (!requestId) errors.push('request_id_required');
  if (!COMMIT.test(commitSha)) errors.push('commit_sha_invalid');

  const cohort = input.cohort === undefined ? COHORT : input.cohort;
  if (!isRecord(cohort) || Object.keys(COHORT).some(key => cohort[key] !== COHORT[key])) {
    errors.push('cohort_must_match_10000_dot_geometry');
  }

  const evidence = input.evidence;
  if (!isRecord(evidence)) {
    holds.push('evidence_bundle_missing');
  }

  const normalized = [];
  for (const [name, expected] of Object.entries(REQUIRED)) {
    const item = isRecord(evidence) ? evidence[name] : undefined;
    if (item === undefined || item === null) {
      holds.push('evidence_missing_' + name);
      continue;
    }
    if (!isRecord(item) || typeof item.status !== 'string' ||
        typeof item.sha256 !== 'string' || !SHA256.test(item.sha256) ||
        item.commitSha !== commitSha) {
      errors.push('evidence_invalid_' + name);
      continue;
    }
    if (item.status === 'FAIL' || item.status === 'FAILED' || item.status === 'REJECTED') {
      errors.push('evidence_reports_failure_' + name);
    } else if (item.status !== expected) {
      holds.push('evidence_not_ready_' + name);
    }
    normalized.push({ name, status: item.status, sha256: item.sha256, commitSha: item.commitSha });
  }

  const verdict = errors.length ? 'FAIL' : holds.length ? 'HOLD' : 'GO';
  const payload = {
    schema: SCHEMA,
    requestId,
    commitSha,
    verdict,
    exitCode: EXIT[verdict],
    cohort: { ...COHORT },
    evidence: normalized.sort((a, b) => a.name.localeCompare(b.name)),
    errors: [...new Set(errors)].sort(),
    holds: [...new Set(holds)].sort(),
    planOnly: true,
    dispatchPerformed: false,
    dispatchAuthorized: false,
    instruction: 'GO is a preflight result only; a separate scoped authorization and dispatcher are required.'
  };
  return { ...payload, integrity: { algorithm: 'SHA-256', sha256: digest(payload) } };
}

function report(verdict, errors, holds, commitSha, evidence) {
  const payload = {
    schema: SCHEMA, requestId: '', commitSha, verdict, exitCode: EXIT[verdict],
    cohort: { ...COHORT }, evidence, errors, holds,
    planOnly: true, dispatchPerformed: false, dispatchAuthorized: false,
    instruction: 'GO is a preflight result only; a separate scoped authorization and dispatcher are required.'
  };
  return { ...payload, integrity: { algorithm: 'SHA-256', sha256: digest(payload) } };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--help') return { help: true };
    if (!['--input', '--output'].includes(argv[i]) || !argv[i + 1] ||
        argv[i + 1].startsWith('--') || args[argv[i].slice(2)]) {
      throw new Error('usage_invalid');
    }
    args[argv[i].slice(2)] = argv[++i];
  }
  if (!args.input) throw new Error('usage_requires_input');
  return args;
}

function main(argv) {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      process.stdout.write('node dispatch-preflight-envelope.cjs --input request.json [--output envelope.json]\n');
      return EXIT.GO;
    }
    const input = JSON.parse(fs.readFileSync(args.input, 'utf8'));
    const result = createDispatchPreflightEnvelope(input);
    const output = JSON.stringify(result, null, 2) + '\n';
    if (args.output) fs.writeFileSync(args.output, output, { flag: 'wx', mode: 0o600 });
    process.stdout.write(output);
    return result.exitCode;
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\n');
    return String(error.message || error).startsWith('usage') ? EXIT.USAGE : EXIT.OPERATIONAL;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { SCHEMA, EXIT, COHORT, REQUIRED, canonical, digest, createDispatchPreflightEnvelope, parseArgs, main };
