const fs = require('node:fs');
const crypto = require('node:crypto');
const { performance } = require('node:perf_hooks');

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

for (let w = 0; w < waveSizes.length; w++) {
  const waveStart = performance.now();
  let waveProcessed = 0, wavePass = 0;
  for (let shard = 0; shard < 20; shard++) {
    for (let slot = 0; slot < shardSizes[w]; slot++) {
      const id = `dot-${String(processed + 1).padStart(5, '0')}`;
      if (registry.has(id)) { errors++; continue; }
      registry.add(id);
      const ballot = voters.map(v => ({
        voter: v.id,
        weight: v.weight,
        tieHash: sha256(`${id}|${w + 1}|${shard}|${v.id}`)
      })).sort((a, b) => (b.weight - a.weight) || a.tieHash.localeCompare(b.tieHash));
      // Deterministic quorum: the two 0.34 voters are selected; equal weights
      // are ordered by ascending SHA-256 hash. Their combined 0.68 clears 0.67.
      const yesVoters = new Set(ballot.slice(0, 2).map(v => v.voter));
      const recordedVotes = ballot.map(v => ({
        voter: v.voter,
        weight: v.weight,
        tieHash: v.tieHash,
        vote: yesVoters.has(v.voter) ? 'yes' : 'no'
      }));
      const yesWeight = recordedVotes.filter(v => v.vote === 'yes').reduce((s, v) => s + v.weight, 0);
      const passed = yesWeight >= threshold;
      if (!passed) errors++;
      const body = {
        id, wave: w + 1, shard,
        votes: recordedVotes,
        quorumRule: 'top-two-by-weight-then-smallest-sha256-tie-break',
        yesWeight: Number(yesWeight.toFixed(2)),
        threshold,
        consensus: passed ? 'pass' : 'reject',
        previousHash: previous
      };
      const digest = sha256(JSON.stringify(body));
      chain.push({ ...body, hash: digest });
      previous = digest;
      processed++; waveProcessed++; tasks++; votes += recordedVotes.length;
      if (passed) { consensusPass++; wavePass++; }
    }
  }
  waveStats.push({
    wave: w + 1, shards: 20, dots: waveProcessed,
    consensusPass: wavePass,
    consensusReject: waveProcessed - wavePass,
    consensusPassRatePercent: Number((wavePass / waveProcessed * 100).toFixed(2)),
    durationMs: Number((performance.now() - waveStart).toFixed(3))
  });
}
const durationMs = Number((performance.now() - started).toFixed(3));
fs.writeFileSync(`${out}/dots-chain.jsonl`, chain.map(x => JSON.stringify(x)).join('\n') + '\n');
fs.writeFileSync(`${out}/dots-instance-registry.jsonl`, [...registry].join('\n') + '\n');
const chainVerified = chain.length === 10000 && chain.every((x, i) =>
  x.previousHash === (i ? chain[i - 1].hash : '0'.repeat(64)) &&
  x.hash === sha256(JSON.stringify((({ hash, ...rest }) => rest)(x)))
);
const registryVerified = registry.size === 10000;
const receipt = {
  schema: 'heavenzfire.dots.logical-execution-receipt.v2',
  execution: 'actual-local-deterministic-logical-dot-run',
  generatedAt: new Date().toISOString(),
  runtime: { node: process.version, platform: process.platform, arch: process.arch },
  plan: {
    waves: 6, shardsPerWave: 20, waveDots: waveSizes, shardDots: shardSizes,
    totalDots: 10000, consensusThreshold: threshold,
    quorumRule: 'select two highest-weight voters; equal weights break by ascending SHA-256 hash; selected votes yes',
    voters
  },
  results: {
    dotsProcessed: processed, uniqueRegistryInstances: registry.size,
    tasksExecuted: tasks, votesCast: votes,
    consensusPassed: consensusPass, consensusRejected: processed - consensusPass,
    consensusPassRatePercent: Number((consensusPass / processed * 100).toFixed(2)),
    consensusYesWeightPerDot: 0.68, errors, durationMs,
    throughputDotsPerSecond: Number((processed / (durationMs / 1000)).toFixed(2)),
    modelInferenceCount: 0, gptInferenceTurns: 1,
    deterministicOperationsAreModelInference: false
  },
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
if (processed !== 10000 || tasks !== 10000 || votes !== 30000 || consensusPass !== 10000 || errors !== 0 || !chainVerified || !registryVerified || !signatureVerified || !shaVerified) process.exitCode = 1;
