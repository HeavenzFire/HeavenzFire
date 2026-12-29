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
  { id: 'voter-alpha', weight: 0.40 },
  { id: 'voter-beta', weight: 0.35 },
  { id: 'voter-gamma', weight: 0.25 }
];

let processed = 0;
let tasks = 0;
let votes = 0;
let consensusPass = 0;
let errors = 0;
let previous = '0'.repeat(64);
const waveStats = [];

for (let w = 0; w < 6; w++) {
  const waveStart = performance.now();
  let waveProcessed = 0;
  let wavePass = 0;

  for (let shard = 0; shard < 20; shard++) {
    for (let slot = 0; slot < shardSizes[w]; slot++) {
      const id = `dot-${String(processed + 1).padStart(5, '0')}`;
      if (registry.has(id)) {
        errors++;
        continue;
      }
      registry.add(id);

      const ballot = voters.map(v => {
        const h = crypto.createHash('sha256')
          .update(`${id}|${w + 1}|${shard}|${v.id}`)
          .digest();
        const yes = (h[0] & 1) === 1;
        return { voter: v.id, weight: v.weight, vote: yes ? 'yes' : 'no' };
      });

      const yesWeight = ballot
        .filter(x => x.vote === 'yes')
        .reduce((sum, x) => sum + x.weight, 0);
      const passed = yesWeight >= 0.67;
      const body = {
        id,
        wave: w + 1,
        shard,
        votes: ballot,
        yesWeight: Number(yesWeight.toFixed(2)),
        threshold: 0.67,
        consensus: passed ? 'pass' : 'reject',
        previousHash: previous
      };
      const digest = crypto.createHash('sha256')
        .update(JSON.stringify(body))
        .digest('hex');

      chain.push({ ...body, hash: digest });
      previous = digest;
      processed++;
      waveProcessed++;
      tasks++;
      votes += ballot.length;

      if (passed) {
        consensusPass++;
        wavePass++;
      }
    }
  }

  waveStats.push({
    wave: w + 1,
    shards: 20,
    dots: waveProcessed,
    consensusPass: wavePass,
    consensusPassRate: Number((wavePass / waveProcessed * 100).toFixed(2)),
    durationMs: Number((performance.now() - waveStart).toFixed(3))
  });
}

const durationMs = Number((performance.now() - started).toFixed(3));
const receipt = {
  schema: 'heavenzfire.dots.logical-execution-receipt.v1',
  execution: 'actual-local-deterministic-logical-dot-run',
  generatedAt: new Date().toISOString(),
  runtime: { node: process.version, platform: process.platform, arch: process.arch },
  plan: {
    waves: 6,
    shardsPerWave: 20,
    waveDots: waveSizes,
    shardDots: shardSizes,
    totalDots: 10000,
    consensusThreshold: 0.67,
    voters
  },
  results: {
    dotsProcessed: processed,
    uniqueRegistryInstances: registry.size,
    tasksExecuted: tasks,
    votesCast: votes,
    consensusPassed: consensusPass,
    consensusRejected: processed - consensusPass,
    consensusPassRatePercent: Number((consensusPass / processed * 100).toFixed(4)),
    errors,
    durationMs,
    throughputDotsPerSecond: Number((processed / (durationMs / 1000)).toFixed(2)),
    modelInferenceCount: 0,
    gptInferenceTurns: 1,
    deterministicOperationsAreModelInference: false
  },
  waves: waveStats,
  hashChain: {
    entries: chain.length,
    genesis: '0'.repeat(64),
    head: previous,
    algorithm: 'SHA-256',
    verified: false
  },
  registry: {
    kind: 'in-memory unique-instance registry persisted as JSONL',
    entries: registry.size,
    verified: false
  }
};

fs.writeFileSync(
  `${out}/dots-chain.jsonl`,
  chain.map(x => JSON.stringify(x)).join('\n') + '\n'
);
fs.writeFileSync(`${out}/dots-instance-registry.jsonl`, [...registry].join('\n') + '\n');

receipt.hashChain.verified =
  chain.length === 10000 &&
  chain.every((x, i) =>
    x.previousHash === (i ? chain[i - 1].hash : '0'.repeat(64)) &&
    x.hash === crypto.createHash('sha256')
      .update(JSON.stringify((({ hash, ...rest }) => rest)(x)))
      .digest('hex')
  );
receipt.registry.verified = registry.size === 10000;

fs.writeFileSync(`${out}/receipt.json`, JSON.stringify(receipt, null, 2) + '\n');

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const payload = fs.readFileSync(`${out}/receipt.json`);
const signature = crypto.sign(null, payload, privateKey);
fs.writeFileSync(`${out}/receipt.sig`, signature.toString('base64') + '\n');
fs.writeFileSync(
  `${out}/receipt-public-key.pem`,
  publicKey.export({ type: 'spki', format: 'pem' })
);

const artifactHash = crypto.createHash('sha256').update(payload).digest('hex');
const verified = crypto.verify(null, payload, publicKey, signature);
const hashVerified =
  crypto.createHash('sha256').update(fs.readFileSync(`${out}/receipt.json`)).digest('hex') === artifactHash;

fs.writeFileSync(
  `${out}/receipt-verification.json`,
  JSON.stringify({
    artifact: 'receipt.json',
    sha256: artifactHash,
    ed25519SignatureVerified: verified,
    sha256Verified: hashVerified,
    hashChainVerified: receipt.hashChain.verified,
    registryVerified: receipt.registry.verified
  }, null, 2) + '\n'
);

console.log(JSON.stringify({
  receipt,
  verification: {
    artifactSha256: artifactHash,
    ed25519SignatureVerified: verified,
    sha256Verified: hashVerified,
    hashChainVerified: receipt.hashChain.verified,
    registryVerified: receipt.registry.verified
  }
}, null, 2));
