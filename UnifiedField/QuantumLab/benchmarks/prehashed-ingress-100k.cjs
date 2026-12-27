'use strict';
const os = require('node:os');
const { performance } = require('node:perf_hooks');

const COUNT = 100000;
const TRIALS = 7;
const MASKS = Object.freeze({
  risk: 0x3ffn, trust: 0x3ffn, evidence: 0x3ffn,
  action: 0xfn, policyVersion: 0xffffn, sourceClass: 0x3fffn
});

function packPosture(p) {
  for (const [k, max] of [['risk',1023],['trust',1023],['evidence',1023],['action',15],['policyVersion',65535],['sourceClass',16383]]) {
    if (!Number.isInteger(p[k]) || p[k] < 0 || p[k] > max) throw new RangeError('invalid ' + k);
  }
  return (BigInt(p.risk)
    | (BigInt(p.trust) << 10n)
    | (BigInt(p.evidence) << 20n)
    | (BigInt(p.action) << 30n)
    | (BigInt(p.policyVersion) << 34n)
    | (BigInt(p.sourceClass) << 50n));
}

function fnv1a64(text) {
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i));
    h = BigInt.asUintN(64, h * 0x100000001b3n);
  }
  return h;
}

function canonical(p) {
  return p.risk + ':' + p.trust + ':' + p.evidence + ':' + p.action + ':' + p.policyVersion + ':' + p.sourceClass;
}

function makeWorkload() {
  const rows = new Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    const p = {
      risk: (i * 17) & 1023,
      trust: (i * 31) & 1023,
      evidence: (i * 47) & 1023,
      action: i % 6,
      policyVersion: 12,
      sourceClass: i % 97
    };
    rows[i] = { ...p, key64: packPosture(p) };
  }
  return rows;
}

function fillStringHash(rows) {
  const out = new BigUint64Array(rows.length);
  let checksum = 0n;
  for (let i = 0; i < rows.length; i++) {
    const key = fnv1a64(canonical(rows[i]));
    out[i] = key;
    checksum = BigInt.asUintN(64, checksum ^ key);
  }
  return { out, checksum };
}

function fillPrehashedVerified(rows) {
  const out = new BigUint64Array(rows.length);
  let checksum = 0n;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const expected = packPosture(row);
    if (row.key64 !== expected) throw new Error('forged or stale key64 at row ' + i);
    out[i] = row.key64;
    checksum = BigInt.asUintN(64, checksum ^ row.key64);
  }
  return { out, checksum };
}

function median(values) {
  const s = [...values].sort((a,b)=>a-b);
  return s[Math.floor(s.length/2)];
}

function measure(fn, rows) {
  const samples = [];
  let last;
  for (let n = 0; n < TRIALS + 2; n++) {
    const t0 = performance.now();
    last = fn(rows);
    const elapsed = performance.now() - t0;
    if (n >= 2) samples.push(elapsed);
  }
  return { medianMs: median(samples), trialsMs: samples, checksum: last.checksum.toString(16) };
}

function verifyForgery(rows) {
  const forged = rows.slice();
  forged[123].key64 ^= 1n;
  try {
    fillPrehashedVerified(forged);
    return false;
  } catch (err) {
    if (!/forged or stale/.test(err.message)) throw err;
    return true;
  }
}

const rows = makeWorkload();
const baseline = measure(fillStringHash, rows);
const prehashed = measure(fillPrehashedVerified, rows);
const producerStart = performance.now();
const producerKeys = rows.map(row => packPosture(row));
const producerMs = performance.now() - producerStart;
const serverPrehashStart = performance.now();
const serverCopy = fillPrehashedVerified(rows);
const serverPrehashMs = performance.now() - serverPrehashStart;
const forgeryRejected = verifyForgery(rows);

process.stdout.write(JSON.stringify({
  schema: 'heavenzfire.prehashed-ingress-benchmark.v1',
  status: 'SYNTHETIC_BENCHMARK',
  taskCount: COUNT,
  trials: TRIALS,
  environment: { node: process.version, platform: process.platform, arch: process.arch, cpu: os.cpus()[0]?.model || 'unknown', logicalCpus: os.cpus().length },
  baseline: { method: 'server-side FNV-1a 64 over canonical posture string', ...baseline },
  prehashed: { method: 'client key64 + server canonical pack verification + 8-byte typed-array store', ...prehashed },
  measured: {
    serverFillSpeedup: baseline.medianMs / prehashed.medianMs,
    producerKeyGenerationMs: producerMs,
    prehashedServerCopyMs: serverPrehashMs,
    endToEndPrehashedMs: producerMs + serverPrehashMs,
    endToEndSpeedup: baseline.medianMs / (producerMs + serverPrehashMs),
    forgeryRejected
  },
  correctness: { baselineRows: COUNT, prehashedRows: serverCopy.out.length, checksum: serverCopy.checksum.toString(16), forgedKeyRejected: forgeryRejected },
  security: {
    rule: 'key64 is an optimization hint only; server recomputes it from canonical posture fields on every row before use.',
    sampledVerification: false,
    unsignedClientKeyTrusted: false,
    caveat: 'This prototype does not authenticate remote producers or replace the authoritative ternary policy gate.'
  },
  limitations: [
    'Synthetic ingress microbenchmark; not wired into production AgentHive or the existing scheduler fill path.',
    'BigInt packing and verification costs are included in the prehashed server path.',
    'No network serialization, signature/MAC, concurrency, memory pressure, or power measurement.',
    'FNV-1a is a benchmark baseline, not a cryptographic integrity primitive.'
  ]
}, null, 2) + '\n');
