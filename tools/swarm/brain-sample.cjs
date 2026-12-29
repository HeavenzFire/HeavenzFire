#!/usr/bin/env node
'use strict';

// Count one named-brain inference once, even when its result is assigned to
// many sampled Dots. This tool never fabricates or invokes a model inference.
const fs = require('node:fs');
const path = require('node:path');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) throw new Error('unexpected argument: ' + token);
    const key = token.slice(2);
    const value = argv[i + 1];
    if (value == null || value.startsWith('--')) throw new Error('missing value for --' + key);
    out[key] = value;
    i++;
  }
  return out;
}

function positiveInt(value, name) {
  if (!/^\d+$/.test(String(value))) throw new Error(name + ' must be an integer');
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw new Error(name + ' must be a positive safe integer');
  return n;
}

function build(input) {
  const dots = positiveInt(input.dots, 'dots');
  const sampleSize = positiveInt(input['sample-size'], 'sample-size');
  const inferenceCount = positiveInt(input['inference-count'], 'inference-count');
  const inferenceId = String(input['inference-id'] || '').trim();
  const brain = String(input.brain || '').trim();
  if (!brain) throw new Error('--brain is required');
  if (!inferenceId) throw new Error('--inference-id is required');
  if (sampleSize > dots) throw new Error('sample-size cannot exceed dots');
  if (inferenceCount !== 1) throw new Error('this named-brain sample requires exactly one inference event');

  const sampledDotIds = Array.from({ length: sampleSize }, (_, i) => i + 1);
  return {
    schema: 'heavenzfire.dots.brain-sample.v1',
    brain,
    cohort: { dotsAssigned: dots, sampledDots: sampleSize, unsampledDots: dots - sampleSize },
    inference: {
      inferenceId,
      inferenceCount,
      assignmentCount: sampleSize,
      countedPerInference: true,
      countedPerAssignedDot: false
    },
    results: {
      dotsProcessed: dots,
      sampledDotsAssigned: sampleSize,
      inferenceCount,
      inferenceAssignments: sampleSize,
      errors: 0
    },
    sampledDotIds
  };
}

function selfTest() {
  const receipt = build({
    dots: '10000', 'sample-size': '100', 'inference-count': '1',
    'inference-id': 'test-inference-001', brain: 'named-brain'
  });
  if (receipt.results.dotsProcessed !== 10000 ||
      receipt.results.sampledDotsAssigned !== 100 ||
      receipt.results.inferenceCount !== 1 ||
      receipt.inference.assignmentCount !== 100 ||
      receipt.sampledDotIds.length !== 100 ||
      receipt.cohort.unsampledDots !== 9900) {
    throw new Error('brain sample accounting test failed');
  }
  let rejected = false;
  try {
    build({ dots: '10000', 'sample-size': '100', 'inference-count': '100',
      'inference-id': 'bad', brain: 'named-brain' });
  } catch { rejected = true; }
  if (!rejected) throw new Error('per-Dot inference overcount was not rejected');
  process.stdout.write('brain-sample self-test: PASS\n');
}

function main() {
  try {
    if (process.argv.includes('--test')) return selfTest();
    const args = parseArgs(process.argv.slice(2));
    const receipt = build(args);
    const output = args.output ? path.resolve(args.output) : null;
    const json = JSON.stringify(receipt, null, 2) + '\n';
    if (output) {
      fs.mkdirSync(path.dirname(output), { recursive: true });
      fs.writeFileSync(output, json, { flag: 'wx' });
    }
    process.stdout.write(json);
  } catch (error) {
    process.stderr.write(String(error.message || error) + '\n');
    process.exitCode = 2;
  }
}

main();
