'use strict';

// Composes existing mathematical subsystems into one deterministic field graph.
// This is a local simulation artifact, not a physical or supernatural field.

const { build72NodeGeometry } = require('./observatory.cjs');
const { buildBraidedTopology } = require('./braid-topology.cjs');
const { gyroidField } = require('../tensor-gyroidial-topology.cjs');

function composeUnifiedField(options = {}) {
  const strands = Number.isInteger(options.strands) ? options.strands : 3;
  const geometry = build72NodeGeometry();
  const braid = buildBraidedTopology({ nodeCount: geometry.length, strands, crossingWord: options.crossingWord });
  const nodes = geometry.map((point, index) => {
    const braidNode = braid.nodes[index];
    const normalized = {
      x: (point.position.x + 1) / 2,
      y: (point.position.y + 1) / 2,
      z: (point.position.z + 1) / 2
    };
    return Object.freeze({
      id: 'field-node-' + String(index + 1).padStart(3, '0'),
      index,
      geometry: point.position,
      normalizedCoordinates: Object.freeze(normalized),
      braid: Object.freeze({
        strand: braidNode.strand,
        lane: braidNode.lane,
        layer: braidNode.layer
      }),
      gyroidFieldValue: Number(gyroidField(normalized).toFixed(10))
    });
  });
  const idByBraidNode = new Map(braid.nodes.map((node, index) => [
    node.id, nodes[index].id
  ]));
  const edges = braid.edges.map(edge => Object.freeze({
    from: idByBraidNode.get(edge.from),
    to: idByBraidNode.get(edge.to),
    kind: edge.kind,
    ...(Number.isInteger(edge.strand) ? { strand: edge.strand } : {})
  }));
  const ids = new Set(nodes.map(node => node.id));
  if (edges.some(edge => !ids.has(edge.from) || !ids.has(edge.to) || edge.from === edge.to)) {
    throw new Error('composed_field_graph_integrity_failure');
  }
  return Object.freeze({
    schema: 'heavenzfire.azrael.unified-field-composition.v1',
    mode: 'SIMULATION_PLAN_ONLY',
    nodeCount: nodes.length,
    edgeCount: edges.length,
    components: Object.freeze({
      geometry: '72-point Fibonacci sphere',
      braid: braid.schema,
      gyroid: 'periodic implicit scalar field'
    }),
    nodes: Object.freeze(nodes),
    edges: Object.freeze(edges),
    braidFingerprint: braid.topologicalFingerprint,
    validation: Object.freeze({
      nodeIdsUnique: ids.size === nodes.length,
      allEdgesResolve: true,
      noSelfLoops: true,
      allNodesHaveGeometry: nodes.every(node => node.geometry && node.normalizedCoordinates),
      allNodesHaveGyroidValue: nodes.every(node => Number.isFinite(node.gyroidFieldValue))
    }),
    boundaries: Object.freeze({
      sensorAccess: false,
      networkAccess: false,
      taskDispatch: false,
      physicalContainment: false,
      externalEntityDetection: false
    })
  });
}

module.exports = { composeUnifiedField };
