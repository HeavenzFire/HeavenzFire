'use strict';

const crypto = require('node:crypto');
const zlib = require('node:zlib');

const MAGIC = Buffer.from('HFWBC3\0\0', 'ascii');
const VERSION = 3;
const HEADER_BYTES = 52;
const FRAME_BYTES = 9;
const MAX_RECORD_BYTES = 1024 * 1024;
const DEFAULT_RESET_INTERVAL = 128;

function writeU32(value) {
  const out = Buffer.allocUnsafe(4);
  out.writeUInt32LE(value >>> 0, 0);
  return out;
}

function hashPayloads(payloads) {
  const hash = crypto.createHash('sha256');
  for (const payload of payloads) {
    hash.update(writeU32(payload.length));
    hash.update(payload);
  }
  return hash.digest();
}

function seededRandom(seed) {
  let state = seed >>> 0;
  return function nextByte() {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state & 0xff;
  };
}

function createCorpus(options = {}) {
  const count = options.count === undefined ? 10000 : options.count;
  const seed = options.seed === undefined ? 729 : options.seed;
  if (!Number.isInteger(count) || count < 1 || count > 100000) {
    throw new RangeError('count must be an integer from 1 through 100000');
  }
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError('seed must be an unsigned 32-bit integer');
  }

  const randomByte = seededRandom(seed);
  const payloads = [];
  const classes = ['json', 'csv', 'log', 'source', 'binary'];

  for (let i = 0; i < count; i += 1) {
    const groupSize = Math.ceil(count / classes.length);
    const kind = classes[Math.min(classes.length - 1, Math.floor(i / groupSize))];
    const id = String(i).padStart(8, '0');
    const tick = (i * 7919 + seed) >>> 0;
    let text;

    if (kind === 'json') {
      const obj = {
        id: id,
        ts: 1796600000 + tick,
        worker: 'worker-' + String(i % 16).padStart(2, '0'),
        state: ['QUEUED  ', 'RUNNING ', 'COMPLETE', 'RETRY   '][i % 4],
        route: '/api/v1/tasks/' + String(i % 97).padStart(2, '0'),
        digest: ('00000000' + tick.toString(16)).slice(-8),
        detail: 'bounded deterministic task record; evidence required'
      };
      text = JSON.stringify(obj);
    } else if (kind === 'csv') {
      text = [
        id,
        String(20 + (i % 70)),
        String(tick % 100000).padStart(5, '0'),
        'node-' + String(i % 32).padStart(2, '0'),
        ['PASS', 'WARN', 'RETRY'][i % 3],
        'sha256:' + ('00000000' + tick.toString(16)).slice(-8),
        'measurement batch ' + String(i % 128).padStart(3, '0')
      ].join(',') + '\n';
    } else if (kind === 'log') {
      text = '2026-12-07T18:' + String(i % 60).padStart(2, '0') +
        ':00.000Z INFO worker=' + String(i % 16).padStart(2, '0') +
        ' task=' + id + ' event=verified status=complete elapsed_ms=' +
        String(tick % 2500).padStart(4, '0') + ' source=local evidence=sha256\n';
    } else if (kind === 'source') {
      text = 'function processTask_' + (i % 23) + '(input) {\n' +
        '  const taskId = "' + id + '";\n' +
        '  const sequence = ' + String(tick).padStart(10, '0') + ';\n' +
        '  if (!input || typeof input !== "object") throw new TypeError("invalid input");\n' +
        '  return { taskId, sequence, accepted: true, payload: input.payload ?? null };\n' +
        '}\n';
    } else {
      const length = 512;
      const bytes = Buffer.allocUnsafe(length);
      for (let j = 0; j < length; j += 1) bytes[j] = randomByte();
      payloads.push(bytes);
      continue;
    }

    const bytes = Buffer.from(text, 'utf8');
    if (bytes.length > MAX_RECORD_BYTES) throw new RangeError('generated record exceeds size limit');
    payloads.push(bytes);
  }

  return payloads;
}

function validatePayloads(payloads) {
  if (!Array.isArray(payloads) || payloads.length < 1 || payloads.length > 100000) {
    throw new TypeError('payloads must be a non-empty array of at most 100000 buffers');
  }
  for (const payload of payloads) {
    if (!Buffer.isBuffer(payload)) throw new TypeError('every payload must be a Buffer');
    if (payload.length > MAX_RECORD_BYTES) throw new RangeError('payload exceeds 1 MiB limit');
  }
}

function encodeRawGzipBaseline(payloads, options = {}) {
  validatePayloads(payloads);
  const level = options.level === undefined ? 6 : options.level;
  const chunks = [
    Buffer.from('HFWB0\0\0\0', 'ascii'),
    writeU32(payloads.length),
    hashPayloads(payloads)
  ];

  for (const payload of payloads) {
    const compressed = zlib.gzipSync(payload, { level, mtime: 0 });
    chunks.push(writeU32(payload.length), writeU32(compressed.length), compressed);
  }
  return Buffer.concat(chunks);
}

function encodeHfwbc3(payloads, options = {}) {
  validatePayloads(payloads);
  const resetInterval = options.resetInterval === undefined ? DEFAULT_RESET_INTERVAL : options.resetInterval;
  const level = options.level === undefined ? 6 : options.level;
  if (!Number.isInteger(resetInterval) || resetInterval < 1 || resetInterval > 65536) {
    throw new RangeError('resetInterval must be an integer from 1 through 65536');
  }

  const digest = hashPayloads(payloads);
  const header = Buffer.alloc(HEADER_BYTES);
  MAGIC.copy(header, 0);
  header.writeUInt32LE(VERSION, 8);
  header.writeUInt32LE(resetInterval, 12);
  header.writeUInt32LE(payloads.length, 16);
  digest.copy(header, 20);

  const chunks = [header];
  const modes = { raw: 0, xorPrevious: 0 };
  let previous = null;

  for (let i = 0; i < payloads.length; i += 1) {
    const current = payloads[i];
    const reset = i % resetInterval === 0;
    const rawCompressed = zlib.gzipSync(current, { level, mtime: 0 });
    let mode = 0;
    let selected = rawCompressed;

    if (!reset && previous && previous.length === current.length) {
      const residual = Buffer.allocUnsafe(current.length);
      for (let j = 0; j < current.length; j += 1) residual[j] = current[j] ^ previous[j];
      const residualCompressed = zlib.gzipSync(residual, { level, mtime: 0 });
      if (residualCompressed.length < rawCompressed.length) {
        mode = 1;
        selected = residualCompressed;
      }
    }

    const frame = Buffer.alloc(FRAME_BYTES);
    frame.writeUInt8(mode, 0);
    frame.writeUInt32LE(current.length, 1);
    frame.writeUInt32LE(selected.length, 5);
    chunks.push(frame, selected);
    if (mode === 0) modes.raw += 1;
    else modes.xorPrevious += 1;
    previous = current;
  }

  return { container: Buffer.concat(chunks), modes, resetInterval, inputSha256: digest.toString('hex') };
}

function decodeHfwbc3(container) {
  if (!Buffer.isBuffer(container)) throw new TypeError('container must be a Buffer');
  if (container.length < HEADER_BYTES) throw new Error('truncated HFWBC3 header');
  if (!container.subarray(0, 8).equals(MAGIC)) throw new Error('invalid HFWBC3 magic');

  const version = container.readUInt32LE(8);
  const resetInterval = container.readUInt32LE(12);
  const count = container.readUInt32LE(16);
  const expectedDigest = container.subarray(20, 52);
  if (version !== VERSION) throw new Error('unsupported HFWBC version: ' + version);
  if (resetInterval < 1 || resetInterval > 65536) throw new Error('invalid reset interval');
  if (count < 1 || count > 100000) throw new Error('invalid record count');

  const payloads = [];
  let offset = HEADER_BYTES;
  let previous = null;

  for (let i = 0; i < count; i += 1) {
    if (offset + FRAME_BYTES > container.length) throw new Error('truncated frame header at record ' + i);
    const mode = container.readUInt8(offset);
    const rawLength = container.readUInt32LE(offset + 1);
    const compressedLength = container.readUInt32LE(offset + 5);
    offset += FRAME_BYTES;

    if (rawLength > MAX_RECORD_BYTES) throw new Error('record exceeds 1 MiB limit at record ' + i);
    if (compressedLength < 1 || offset + compressedLength > container.length) {
      throw new Error('invalid compressed length at record ' + i);
    }
    if (mode !== 0 && mode !== 1) throw new Error('unknown predictor mode at record ' + i);
    if (i % resetInterval === 0 && mode !== 0) throw new Error('predictor state must reset at record ' + i);
    if (mode === 1 && (!previous || previous.length !== rawLength)) {
      throw new Error('predictor length/state mismatch at record ' + i);
    }

    const compressed = container.subarray(offset, offset + compressedLength);
    offset += compressedLength;
    let decoded;
    try {
      decoded = zlib.gunzipSync(compressed, { maxOutputLength: Math.max(1, rawLength) });
    } catch (error) {
      throw new Error('decompression failed at record ' + i + ': ' + error.message);
    }
    if (decoded.length !== rawLength) throw new Error('decoded length mismatch at record ' + i);

    if (mode === 1) {
      const restored = Buffer.allocUnsafe(rawLength);
      for (let j = 0; j < rawLength; j += 1) restored[j] = decoded[j] ^ previous[j];
      decoded = restored;
    }
    payloads.push(decoded);
    previous = decoded;
  }

  if (offset !== container.length) throw new Error('trailing bytes after final record');
  const actualDigest = hashPayloads(payloads);
  if (!crypto.timingSafeEqual(actualDigest, expectedDigest)) {
    throw new Error('payload SHA-256 integrity check failed');
  }
  return payloads;
}

function benchmark(options = {}) {
  const payloads = options.payloads || createCorpus({ count: options.count, seed: options.seed });
  validatePayloads(payloads);

  const inputBytes = payloads.reduce((sum, payload) => sum + payload.length, 0);
  const inputDigest = hashPayloads(payloads).toString('hex');

  const baselineStart = process.hrtime.bigint();
  const baseline = encodeRawGzipBaseline(payloads, options);
  const baselineEncodeMs = Number(process.hrtime.bigint() - baselineStart) / 1e6;

  const encodeStart = process.hrtime.bigint();
  const encoded = encodeHfwbc3(payloads, options);
  const encodeMs = Number(process.hrtime.bigint() - encodeStart) / 1e6;

  const decodeStart = process.hrtime.bigint();
  const decoded = decodeHfwbc3(encoded.container);
  const decodeMs = Number(process.hrtime.bigint() - decodeStart) / 1e6;
  const outputDigest = hashPayloads(decoded).toString('hex');

  return {
    schema: 'heavenzfire.hfwbc3.benchmark.v1',
    corpus: options.corpusName || 'deterministic-mixed-synthetic',
    syntheticCorpus: !options.payloads,
    recordCount: payloads.length,
    inputBytes,
    inputSha256: inputDigest,
    baseline: {
      codec: 'gzip-per-record',
      containerBytes: baseline.length,
      ratio: inputBytes / baseline.length,
      encodeMs: baselineEncodeMs
    },
    hfwbc3: {
      codec: 'HFWBC3-xor-previous+gzip',
      containerBytes: encoded.container.length,
      ratio: inputBytes / encoded.container.length,
      savingsPercent: (1 - encoded.container.length / inputBytes) * 100,
      vsBaselinePercent: (1 - encoded.container.length / baseline.length) * 100,
      encodeMs,
      decodeMs,
      resetInterval: encoded.resetInterval,
      modes: encoded.modes,
      roundTripExact: inputDigest === outputDigest,
      outputSha256: outputDigest
    },
    interpretation: 'Synthetic benchmark only. It is not evidence of performance on an external production corpus or of a general-purpose compression advantage.'
  };
}

function parseArgs(argv) {
  const options = { count: 10000, seed: 729 };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--count') options.count = Number(argv[++i]);
    else if (argv[i] === '--seed') options.seed = Number(argv[++i]);
    else if (argv[i] === '--json') options.json = true;
    else if (argv[i] === '--reset-interval') options.resetInterval = Number(argv[++i]);
    else throw new Error('unknown argument: ' + argv[i]);
  }
  return options;
}

if (require.main === module) {
  try {
    const options = parseArgs(process.argv.slice(2));
    const result = benchmark(options);
    if (options.json) process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    else {
      process.stdout.write('HFWBC v3 deterministic benchmark\n');
      process.stdout.write('Records: ' + result.recordCount + ' | input: ' + result.inputBytes + ' bytes\n');
      process.stdout.write('GZip baseline: ' + result.baseline.containerBytes + ' bytes | ratio ' + result.baseline.ratio.toFixed(4) + '\n');
      process.stdout.write('HFWBC3: ' + result.hfwbc3.containerBytes + ' bytes | ratio ' + result.hfwbc3.ratio.toFixed(4) + ' | vs baseline ' + result.hfwbc3.vsBaselinePercent.toFixed(2) + '%\n');
      process.stdout.write('Modes: raw=' + result.hfwbc3.modes.raw + ', XOR-previous=' + result.hfwbc3.modes.xorPrevious + '\n');
      process.stdout.write('Round trip exact: ' + result.hfwbc3.roundTripExact + '\n');
      process.stdout.write(result.interpretation + '\n');
    }
  } catch (error) {
    process.stderr.write(error.stack + '\n');
    process.exitCode = 1;
  }
}

module.exports = {
  createCorpus,
  encodeRawGzipBaseline,
  encodeHfwbc3,
  decodeHfwbc3,
  benchmark,
  hashPayloads,
  DEFAULT_RESET_INTERVAL
};
