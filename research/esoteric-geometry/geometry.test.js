'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { regularPolygon, polygonMetrics, hexagram, symmetrySignature } = require('./geometry');

test('regular hexagon has six vertices and expected unit-radius area', () => {
  const points = regularPolygon(6, 1);
  const metrics = polygonMetrics(points);
  assert.equal(metrics.vertices, 6);
  assert.ok(Math.abs(metrics.area - (3 * Math.sqrt(3) / 2)) < 1e-10);
});

test('hexagram is composed of two alternating equilateral triangles', () => {
  const shape = hexagram(1);
  assert.equal(shape.outer.length, 6);
  assert.equal(shape.triangles.length, 2);
  for (const triangle of shape.triangles) {
    const lengths = triangle.map((p, i) => Math.hypot(triangle[(i + 1) % 3].x - p.x, triangle[(i + 1) % 3].y - p.y));
    assert.ok(Math.max(...lengths) - Math.min(...lengths) < 1e-10);
  }
});

test('symmetry signature is invariant under rotation', () => {
  const a = symmetrySignature(regularPolygon(6, 2, 0));
  const b = symmetrySignature(regularPolygon(6, 2, Math.PI / 7));
  assert.deepEqual(a, b);
});

test('invalid polygon sizes and radii are rejected', () => {
  assert.throws(() => regularPolygon(2), RangeError);
  assert.throws(() => regularPolygon(6, 0), RangeError);
});
