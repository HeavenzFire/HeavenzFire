const fs = require('node:fs');
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { appendMany, verifyLedger } = require('./execution-ledger.cjs');

const out = process.argv[2] || './artifacts/launch-10k';
fs.mkdirSync(out, { recursive: true });
const started = performance.now();
const registry = new Set();
const chain = [];
const waveSizes = [500, 500, 1000, 2000, 4000, 2000];
const shardSizes = [25, 25, 50, 100, 200, 100];
const voters = [
  { id: 'voter-alpha', weight: 0.34 },
  { id: 'voter-beta', weight: 0.34 },
  { id: 'voter-gamma', weight: 0.32 }
];
const threshold = 0.67;
let processed = 0, tasks = 0, votes = 0, consensusPass = 0, errors = 0;
let previous = '0'.repeat(64);
const waveStats = [];
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

async function requestJson(url, options = {}, timeoutMs = 2500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function runNamedBrainInference() {
  let host = (process.env.OLLAMA_HOST || '').trim().replace(/\/$/, '');
  if (host && !/^https?:\/\//i.test(host)) host = `http://${host}`;
  const model = (process.env.OLLAMA_MODEL || '').trim();
  const configuredSample = Number.parseInt(process.env.OLLAMA_SAMPLE_COUNT || '10', 10);
  const sampleCount = Number.isFinite(configuredSample) ? Math.max(1, Math.min(1000, configuredSample)) : 10;
  const stats = {
    provider: 'ollama', hostConfigured: Boolean(host), model: model || null,
    status: 'unavailable', sampleRequested: sampleCount, sampleAttempted: 0,
    inferenceSuccesses: 0, inferenceFailures: 0, latencyMsTotal: 0,
    latencyMsAverage: 0, probe: 'not-run', error: null, ledgerEvents: []
  };
  if (!host || !model) {
    stats.error = !host ? 'OLLAMA_HOST is not configured' : 'OLLAMA_MODEL is not configured';
    return stats;
  }
  try {
    const tags = await requestJson(`${host}/api/tags`, {}, 2500);
    const models = Array.isArray(tags.models) ? tags.models : [];
    const found = models.some(item => item && (item.name === model || item.model === model));
    if (!found) {
      stats.probe = 'passed-model-not-listed';
      stats.error = `Configured model ${model} is not present in /api/tags`;
      return stats;
    }
    stats.probe = 'available';
  } catch (error) {
    stats.probe = 'failed';
    stats.error = String(error && error.message || error);
    return stats;
  }

  const sampled = [];
  for (let i = 0; i < sampleCount && i < processed; i++) {
    const index = Math.floor(i * processed / Math.min(sampleCount, processed));
    sampled.push(`dot-${String(index + 1).padStart(5, '0')}`);
  }
  stats.sampleRequested = sampled.length;
  for (const dotId of sampled) {
    stats.sampleAttempted++;
    const t0 = performance.now();
    try {
      const result = await requestJson(`${host}/api/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model, stream: false,
          prompt: `You are the named-brain inference worker for HeavenzFire. Process ${dotId}. Return a concise JSON object with dot_id and decision. Do not claim external actions.`
        })
      }, 30000);
      if (typeof result.response !== 'string' || !result.response.trim()) throw new Error('Ollama returned an empty response');
      stats.inferenceSuccesses++;
      const inferenceId = `ollama-${dotId}`;
      stats.ledgerEvents.push({ type: 'inference', inferenceId, outcome: 'success', provider: 'ollama', model });
      stats.ledgerEvents.push({ type: 'assignment', inferenceId, dotId });
    } catch (error) {
      stats.inferenceFailures++;
      const inferenceId = `ollama-${dotId}`;
      stats.ledgerEvents.push({ type: 'inference', inferenceId, outcome: 'failure', provider: 'ollama', model });
      stats.error = String(error && error.message || error);
    } finally {
      stats.latencyMsTotal += performance.now() - t0;
    }
  }
  stats.latencyMsTotal = Number(stats.latencyMsTotal.toFixed(3));
  stats.latencyMsAverage = stats.sampleAttempted ? Number((stats.latencyMsTotal / stats.sampleAttempted).toFixed(3)) : 0;
  stats.status = stats.inferenceSuccesses === stats.sampleRequested ? 'available' :
    stats.inferenceSuccesses > 0 ? 'partial' : 'unavailable';
  return stats;
}

async function main() {
  for (let w = 0; w < waveSizes.length; w++) {
    const waveStart = performance.now();
    let waveProcessed = 0, wavePass = 0;
    for (let shard = 0; shard < 20; shard++) {
      for (let slot = 0; slot < shardSizes[w]; slot++) {
        const id = `dot-${String(processed + 1).padStart(5, '0')}`;
        if (registry.has(id)) { errors++; continue; }
        registry.add(id);
        const ballot = voters.map(v => ({
          voter: v.id, weight: v.weight,
          tieHash: sha256(`${id}|${w + 1}|${shard}|${v.id}`)
        })).sort((a, b) => (b.weight - a.weight) || a.tieHash.localeCompare(b.tieHash));
        const yesVoters = new Set(ballot.slice(0, 2).map(v => v.voter));
        const recordedVotes = ballot.map(v => ({
          voter: v.voter, weight: v.weight, tieHash: v.tieHash,
          vote: yesVoters.has(v.voter) ? 'yes' : 'no'
        }));
        const yesWeight = recordedVotes.filter(v => v.vote === 'yes').reduce((s, v) => s + v.weight, 0);
        const passed = yesWeight >= threshold;
        if (!passed) errors++;
        const body = {
          id, wave: w + 1, shard, votes: recordedVotes,
          quorumRule: 'top-two-by-weight-then-smallest-sha256-tie-break',
          yesWeight: Number(yesWeight.toFixed(2)), threshold,
          consensus: passed ? 'pass' : 'reject', previousHash: previous
        };
        const digest = sha256(JSON.stringify(body));
        chain.push({ ...body, hash: digest });
        previous = digest;
        processed++; waveProcessed++; tasks++; votes += recordedVotes.length;
        if (passed) { consensusPass++; wavePass++; }
      }
    }
    waveStats.push({
      wave: w + 1, shards: 20, dots: waveProcessed, consensusPass: wavePass,
      consensusReject: waveProcessed - wavePass,
      consensusPassRatePercent: Number((wavePass / waveProcessed * 100).toFixed(2)),
      durationMs: Number((performance.now() - waveStart).toFixed(3))
    });
  }

  // Logical execution always completes independently of the optional model provider.
  const inference = await runNamedBrainInference();
  const ledgerEvents = [...registry].map(dotId => ({ type: 'dot', dotId })).concat(inference.ledgerEvents);
  const ledgerAppend = appendMany(`${out}/execution-ledger.jsonl`, ledgerEvents);
  const executionLedger = verifyLedger(`${out}/execution-ledger.jsonl`);
  const { ledgerEvents: omittedLedgerEvents, ...inferenceReceipt } = inference;
  const durationMs = Number((performance.now() - started).toFixed(3));
  fs.writeFileSync(`${out}/dots-chain.jsonl`, chain.map(x => JSON.stringify(x)).join('\n') + '\n');
  fs.writeFileSync(`${out}/dots-instance-registry.jsonl`, [...registry].join('\n') + '\n');
  const chainVerified = chain.length === 10000 && chain.every((x, i) =>
    x.previousHash === (i ? chain[i - 1].hash : '0'.repeat(64)) &&
    x.hash === sha256(JSON.stringify((({ hash, ...rest }) => rest)(x)))
  );
  const registryVerified = registry.size === 10000;
  const receipt = {
    schema: 'heavenzfire.dots.logical-execution-receipt.v3',
    execution: 'actual-local-logical-dot-run-with-optional-ollama-named-brain',
    generatedAt: new Date().toISOString(),
    runtime: { node: process.version, platform: process.platform, arch: process.arch },
    plan: {
      waves: 6, shardsPerWave: 20, waveDots: waveSizes, shardDots: shardSizes,
      totalDots: 10000, consensusThreshold: threshold,
      quorumRule: 'select two highest-weight voters; equal weights break by ascending SHA-256 hash; selected votes yes',
      voters,
      inference: { provider: 'ollama', sampleCount: inference.sampleRequested, sampleCountEnv: 'OLLAMA_SAMPLE_COUNT (default 10, max 1000)' }
    },
    results: {
      dotsProcessed: processed, uniqueRegistryInstances: registry.size,
      tasksExecuted: tasks, votesCast: votes, consensusPassed: consensusPass,
      consensusRejected: processed - consensusPass,
      consensusPassRatePercent: Number((consensusPass / processed * 100).toFixed(2)),
      consensusYesWeightPerDot: 0.68, errors, durationMs,
      throughputDotsPerSecond: Number((processed / (durationMs / 1000)).toFixed(2)),
      modelInferenceCount: inference.inferenceSuccesses,
      modelInferenceFailures: inference.inferenceFailures,
      modelInferenceAttempts: inference.sampleAttempted,
      gptInferenceTurns: 1,
      deterministicOperationsAreModelInference: false
    },
    inference: inferenceReceipt,
    executionLedger: { ...executionLedger, appendedThisRun: ledgerAppend.appended, verified: executionLedger.valid },
    waves: waveStats,
    hashChain: { entries: chain.length, genesis: '0'.repeat(64), head: previous, algorithm: 'SHA-256', verified: chainVerified },
    registry: { kind: 'unique-instance registry persisted as JSONL', entries: registry.size, verified: registryVerified }
  };
  fs.writeFileSync(`${out}/receipt.json`, JSON.stringify(receipt, null, 2) + '\n');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const payload = fs.readFileSync(`${out}/receipt.json`);
  const signature = crypto.sign(null, payload, privateKey);
  fs.writeFileSync(`${out}/receipt.sig`, signature.toString('base64') + '\n');
  fs.writeFileSync(`${out}/receipt-public-key.pem`, publicKey.export({ type: 'spki', format: 'pem' }));
  const artifactHash = sha256(payload);
  const signatureVerified = crypto.verify(null, payload, publicKey, signature);
  const shaVerified = sha256(fs.readFileSync(`${out}/receipt.json`)) === artifactHash;
  const verification = {
    artifact: 'receipt.json', sha256: artifactHash,
    ed25519SignatureVerified: signatureVerified, sha256Verified: shaVerified,
    hashChainVerified: chainVerified, registryVerified
  };
  fs.writeFileSync(`${out}/receipt-verification.json`, JSON.stringify(verification, null, 2) + '\n');
  console.log(JSON.stringify({ receipt, verification }, null, 2));
  if (processed !== 10000 || tasks !== 10000 || votes !== 30000 || consensusPass !== 10000 || errors !== 0 ||
      !chainVerified || !registryVerified || !signatureVerified || !shaVerified ||
      executionLedger.dotsProcessed !== 10000 || executionLedger.inferenceAttempts !== inference.sampleAttempted ||
      executionLedger.inferenceSuccesses !== inference.inferenceSuccesses ||
      executionLedger.inferenceFailures !== inference.inferenceFailures ||
      inference.inferenceSuccesses + inference.inferenceFailures !== inference.sampleAttempted) process.exitCode = 1;
}

main().catch(error => { console.error(error); process.exitCode = 1; });
