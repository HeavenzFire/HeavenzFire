'use strict';

// Deterministic braid-group-inspired graph construction.
// Finite computational model only; no physical or external-entity mechanism.

function normalizeConfig(options = {}) {
  const strands = Number.isInteger(options.strands) ? options.strands : 3;
  const nodeCount = Number.isInteger(options.nodeCount) ? options.nodeCount : 72;
  if (strands < 2 || strands > 12) throw new RangeError('strands must be between 2 and 12');
  if (nodeCount < strands || nodeCount > 10000 || nodeCount % strands !== 0) {
    throw new RangeError('nodeCount must be between strands and 10000 and divisible by strands');
  }
  const layers = nodeCount / strands;
  if (layers < 2) throw new RangeError('at least two layers are required');
  const defaults = [1, -2, 1, 2, -1, 2];
  const crossingWord = Array.isArray(options.crossingWord)
    ? [...options.crossingWord]
    : Array.from({ length: layers - 1 }, (_, i) => defaults[i % defaults.length]);
  if (crossingWord.length !== layers - 1 ||
      crossingWord.some(g => !Number.isInteger(g) || g === 0 || Math.abs(g) >= strands)) {
    throw new RangeError('crossingWord must contain layers-1 signed generators in +/-[1,strands-1]');
  }
  return { strands, nodeCount, layers, crossingWord };
}

function permutationCycles(permutation) {
  const visited = new Set();
  const cycles = [];
  for (let start = 0; start < permutation.length; start++) {
    if (visited.has(start)) continue;
    const cycle = [];
    let current = start;
    while (!visited.has(current)) {
      visited.add(current);
      cycle.push(current);
      current = permutation[current];
    }
    cycles.push(cycle);
  }
  return cycles;
}

function buildBraidedTopology(options = {}) {
  const { strands, nodeCount, layers, crossingWord } = normalizeConfig(options);
  const nodeId = (layer, lane) =>
    'braid-' + String(layer + 1).padStart(2, '0') + '-' + String(lane + 1).padStart(2, '0');
  const nodes = [];
  const edges = [];
  const crossings = [];
  const strandAtLane = Array.from({ length: strands }, (_, i) => i);
  const strandPosition = Array.from({ length: strands }, (_, i) => i);

  for (let layer = 0; layer < layers; layer++) {
    for (let lane = 0; lane < strands; lane++) {
      const angle = 2 * Math.PI * lane / strands;
      nodes.push(Object.freeze({
        id: nodeId(layer, lane),
        layer,
        lane,
        strand: strandAtLane[lane],
        position: Object.freeze({
          x: Number(Math.cos(angle).toFixed(10)),
          y: Number(Math.sin(angle).toFixed(10)),
          z: Number((layer / (layers - 1)).toFixed(10))
        })
      }));
    }
    if (layer === layers - 1) continue;

    const generator = crossingWord[layer];
    const left = Math.abs(generator) - 1;
    const right = left + 1;
    const leftStrand = strandAtLane[left];
    const rightStrand = strandAtLane[right];
    const previousPositions = [...strandPosition];

    crossings.push(Object.freeze({
      step: layer + 1,
      generator,
      overUnderConvention: generator > 0 ? 'positive-crossing' : 'negative-crossing',
      strands: Object.freeze([leftStrand, rightStrand])
    }));

    [strandAtLane[left], strandAtLane[right]] =
      [strandAtLane[right], strandAtLane[left]];
    strandPosition[leftStrand] = right;
    strandPosition[rightStrand] = left;

    for (let strand = 0; strand < strands; strand++) {
      edges.push(Object.freeze({
        from: nodeId(layer, previousPositions[strand]),
        to: nodeId(layer + 1, strandPosition[strand]),
        kind: 'longitudinal-strand',
        strand
      }));
    }
  }

  for (let layer = 0; layer < layers; layer++) {
    for (let lane = 0; lane < strands; lane++) {
      edges.push(Object.freeze({
        from: nodeId(layer, lane),
        to: nodeId(layer, (lane + 1) % strands),
        kind: 'transverse-layer-coupling'
      }));
    }
  }

  const permutation = Array.from({ length: strands }, (_, strand) => strandPosition[strand]);
  const cycles = permutationCycles(permutation);
  const writhe = crossingWord.reduce((sum, crossing) => sum + Math.sign(crossing), 0);
  const degrees = Object.fromEntries(nodes.map(node => [node.id, 0]));
  for (const edge of edges) degrees[edge.from]++;

  return Object.freeze({
    schema: 'heavenzfire.azrael.braided-topology.v1',
    mode: 'SIMULATION_PLAN_ONLY',
    geometry: 'layered-strand-braid-with-cyclic-transverse-coupling',
    nodeCount,
    edgeCount: edges.length,
    strands,
    layers,
    nodes: Object.freeze(nodes),
    edges: Object.freeze(edges),
    crossings: Object.freeze(crossings),
    topologicalFingerprint: Object.freeze({
      crossingWord: Object.freeze(crossingWord),
      strandPermutation: Object.freeze(permutation),
      permutationCycles: Object.freeze(cycles.map(cycle => Object.freeze(cycle))),
      cycleCount: cycles.length,
      writhe,
      note: 'Permutation and writhe are useful fingerprints, not complete invariants of braid or knot equivalence.'
    }),
    guarantees: Object.freeze({
      deterministic: true,
      allEdgesReferenceKnownNodes: true,
      noNetworkOperations: true,
      noTaskDispatch: true,
      noExternalEntityInteraction: true
    }),
    limitations: Object.freeze([
      'A discrete graph emulation; not a physical containment field.',
      'Crossing signs follow the documented computational convention.',
      'The graph does not attract, detect, bind, or control external entities.',
      'A topology fingerprint does not prove physical behavior or complete topological equivalence.'
    ]),
    outDegree: Object.freeze(degrees)
  });
}

module.exports = { buildBraidedTopology, permutationCycles };
