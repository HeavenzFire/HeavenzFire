'use strict';

// Pure mathematical primitives for studying historical geometric symbols.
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

function distance(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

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
  const triangleA = [outer[0], outer[2], outer[4]];
  const triangleB = [outer[1], outer[3], outer[5]];
  return { outer, triangles: [triangleA, triangleB], metrics: polygonMetrics(outer) };
}

function symmetrySignature(points, digits = 8) {
  const center = points.reduce((acc, p) => ({ x: acc.x + p.x / points.length, y: acc.y + p.y / points.length }), { x: 0, y: 0 });
  const radii = points.map(p => Number(distance(center, p).toFixed(digits))).sort((a, b) => a - b);
  const edgeLengths = points.map((p, i) => Number(distance(p, points[(i + 1) % points.length]).toFixed(digits))).sort((a, b) => a - b);
  return { vertexCount: points.length, radii, edgeLengths };
}

module.exports = { regularPolygon, polygonMetrics, hexagram, symmetrySignature, distance };
