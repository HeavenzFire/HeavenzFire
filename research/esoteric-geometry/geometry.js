'use strict';

// Deterministic geometry primitives for studying historical and composite symbols.
// This module does not perform invocations, network calls, or external actions.

const TAU = Math.PI * 2;

function regularPolygon(sides, radius = 1, rotation = -Math.PI / 2) {
  if (!Number.isInteger(sides) || sides < 3) throw new RangeError('sides must be an integer >= 3');
  if (!Number.isFinite(radius) || radius <= 0) throw new RangeError('radius must be positive and finite');
  if (!Number.isFinite(rotation)) throw new TypeError('rotation must be finite');
  return Array.from({ length: sides }, (_, i) => ({
    x: radius * Math.cos(rotation + TAU * i / sides),
    y: radius * Math.sin(rotation + TAU * i / sides)
  }));
}

function distance(a, b) { return Math.hypot(b.x - a.x, b.y - a.y); }

function polygonMetrics(points) {
  if (!Array.isArray(points) || points.length < 3) throw new RangeError('at least three points are required');
  const perimeter = points.reduce((sum, point, i) => sum + distance(point, points[(i + 1) % points.length]), 0);
  const twiceArea = points.reduce((sum, point, i) => {
    const next = points[(i + 1) % points.length];
    return sum + point.x * next.y - next.x * point.y;
  }, 0);
  return { vertices: points.length, perimeter, signedArea: twiceArea / 2, area: Math.abs(twiceArea / 2) };
}

function hexagram(radius = 1, rotation = -Math.PI / 2) {
  const outer = regularPolygon(6, radius, rotation);
  return { outer, triangles: [[outer[0], outer[2], outer[4]], [outer[1], outer[3], outer[5]]], metrics: polygonMetrics(outer) };
}

function starPolygon(points, step, radius = 1, rotation = -Math.PI / 2) {
  if (!Number.isInteger(points) || points < 3) throw new RangeError('points must be an integer >= 3');
  if (!Number.isInteger(step) || step < 1 || step >= points) throw new RangeError('step must be between 1 and points - 1');
  const vertices = regularPolygon(points, radius, rotation);
  const paths = [];
  const visited = new Set();
  for (let start = 0; start < points; start++) {
    if (visited.has(start)) continue;
    const path = [];
    let index = start;
    while (!visited.has(index)) {
      visited.add(index);
      path.push(vertices[index]);
      index = (index + step) % points;
    }
    paths.push(path);
  }
  return { vertices, paths };
}

function symmetrySignature(points, digits = 8) {
  const center = points.reduce((acc, p) => ({ x: acc.x + p.x / points.length, y: acc.y + p.y / points.length }), { x: 0, y: 0 });
  const radii = points.map(p => Number(distance(center, p).toFixed(digits))).sort((a, b) => a - b);
  const edgeLengths = points.map((p, i) => Number(distance(p, points[(i + 1) % points.length]).toFixed(digits))).sort((a, b) => a - b);
  return { vertexCount: points.length, radii, edgeLengths };
}

// Composite canvas: independent layers are deliberately retained so each motif
// can be inspected, toggled, measured, and compared without losing provenance.
function compositeSeal(options = {}) {
  const radius = options.radius ?? 1;
  if (!Number.isFinite(radius) || radius <= 0) throw new RangeError('radius must be positive and finite');
  const rotation = options.rotation ?? -Math.PI / 2;
  const circleRadii = options.circleRadii ?? [radius, radius * 0.78, radius * 0.56];
  if (!Array.isArray(circleRadii) || circleRadii.some(r => !Number.isFinite(r) || r <= 0 || r > radius)) {
    throw new RangeError('circleRadii must contain positive radii no larger than radius');
  }
  const outerHex = regularPolygon(6, radius, rotation);
  const hex = hexagram(radius * 0.78, rotation);
  const pent = starPolygon(5, 2, radius * 0.48, rotation);
  const upperTriangle = regularPolygon(3, radius * 0.56, rotation);
  const lowerTriangle = regularPolygon(3, radius * 0.56, rotation + Math.PI);
  return {
    schemaVersion: 1,
    kind: 'composite-research-canvas',
    note: 'A modern geometric overlay of motifs for comparison; not a claim that this exact composite is a historical seal.',
    layers: [
      { id: 'concentric-circles', type: 'circles', radii: circleRadii },
      { id: 'outer-hexagon', type: 'polygon', points: outerHex },
      { id: 'hexagram', type: 'star', points: hex.outer, paths: hex.triangles },
      { id: 'pentagram', type: 'star', points: pent.vertices, paths: pent.paths },
      { id: 'upper-triangle', type: 'polygon', points: upperTriangle },
      { id: 'lower-triangle', type: 'polygon', points: lowerTriangle }
    ]
  };
}

module.exports = { regularPolygon, polygonMetrics, hexagram, symmetrySignature, distance, starPolygon, compositeSeal };
