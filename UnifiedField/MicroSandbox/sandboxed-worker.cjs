'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MAX_ITERATIONS = 100000;
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function runTask(input) {
  if (!input || input.schema !== 'heavenzfire.worker-task.v1' ||
      typeof input.taskId !== 'string' || !ID_RE.test(input.taskId) ||
      input.handler !== 'sha256.v1' ||
      typeof input.seed !== 'string' || input.seed.length < 1 || input.seed.length > 256 ||
      !Number.isSafeInteger(input.iterations) || input.iterations < 1 ||
      input.iterations > MAX_ITERATIONS) {
    throw new Error('sandbox_worker_task_invalid');
  }
  let output = input.seed;
  for (let i = 0; i < input.iterations; i++) output = sha256(output + ':' + i);
  return {
    schema: 'heavenzfire.worker-result.v1',
    taskId: input.taskId,
    handler: input.handler,
    iterations: input.iterations,
    inputSha256: sha256(JSON.stringify(input)),
    output,
    outputSha256: sha256(output),
    status: 'completed'
  };
}

function main() {
  const inputPath = process.argv[2];
  if (typeof inputPath !== 'string' || !inputPath.startsWith('/workspace/') ||
      path.extname(inputPath) !== '.json') throw new Error('sandbox_worker_input_path_invalid');
  const input = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  process.stdout.write(JSON.stringify(runTask(input)) + '\n');
}

if (require.main === module) {
  try { main(); }
  catch (error) {
    process.stderr.write('SANDBOX_WORKER_FAILED=' + String(error.message || error).slice(0, 200) + '\n');
    process.exitCode = 1;
  }
}

module.exports = { runTask, MAX_ITERATIONS };
