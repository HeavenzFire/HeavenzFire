'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { planGyroidialMesh, rankTaskCandidates } = require('./tensor-gyroidial-topology.cjs');

function parseArgs(argv) {
  const args = { input: null, maxNeighbors: 3, maxDistance: 0.55, surfaceTolerance: 0.9 };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--input' && argv[i + 1]) args.input = argv[++i];
    else if (key === '--max-neighbors' && argv[i + 1]) args.maxNeighbors = Number(argv[++i]);
    else if (key === '--max-distance' && argv[i + 1]) args.maxDistance = Number(argv[++i]);
    else if (key === '--surface-tolerance' && argv[i + 1]) args.surfaceTolerance = Number(argv[++i]);
    else if (key === '--help') args.help = true;
    else throw new Error('unknown or incomplete argument: ' + key);
  }
  return args;
}

function main(argv) {
  const args = parseArgs(argv);
  if (args.help) {
    process.stdout.write('Usage: node tensor-gyroidial-topology-cli.cjs --input <manifest.json> [--max-neighbors 1..16] [--max-distance 0..0.866] [--surface-tolerance 0..1.5]\n');
    process.stdout.write('Produces a deterministic PLAN_ONLY gyroid-informed mesh proposal; no network or dispatch operations occur.\n');
    return 0;
  }
  if (!args.input) throw new Error('--input is required');
  const file = path.resolve(args.input);
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error('input must be a regular file no larger than 1 MiB');
  const input = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!input || typeof input !== 'object' || Array.isArray(input) || !Array.isArray(input.nodes)) {
    throw new Error('input JSON must be an object with a nodes array');
  }
  const plan = planGyroidialMesh(input.nodes, {
    maxNeighbors: args.maxNeighbors,
    maxDistance: args.maxDistance,
    surfaceTolerance: args.surfaceTolerance
  });
  const output = { plan };
  if (input.task !== undefined) output.taskCandidates = rankTaskCandidates(input.task, plan);
  process.stdout.write(JSON.stringify(output, null, 2) + '\n');
  return 0;
}

if (require.main === module) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (error) {
    process.stderr.write('tensor gyroidial planner error: ' + error.message + '\n');
    process.exitCode = 2;
  }
}

module.exports = { parseArgs, main };
