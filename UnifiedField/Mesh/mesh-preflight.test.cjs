'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { inspect } = require('./mesh-preflight.cjs');

test('preflight returns the versioned HeavenzFire Mesh schema', () => {
  const report = inspect();
  assert.equal(report.schema, 'heavenzfire.mesh-preflight.v1');
  assert.equal(report.product, 'HeavenzFire Mesh');
  assert.ok(Array.isArray(report.tunnel_driver_candidates));
  assert.ok(Array.isArray(report.windows_wireguard_services));
});

test('preflight is read-only and never claims an active mesh', () => {
  const report = inspect();
  assert.equal(report.active_tunnel_verified, false);
  assert.equal(report.control_plane_configured, false);
  assert.equal(report.routes_modified, false);
  assert.equal(report.firewall_modified, false);
  assert.equal(report.listener_started, false);
});
