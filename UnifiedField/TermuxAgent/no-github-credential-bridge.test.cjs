'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const excluded = [
  'Install-GitHubBridgeAutostart.ps1',
  'README-GITHUB-BRIDGE.md',
  'Start-GitHubBridge.ps1',
  'github-bridge-server.cjs',
  'github-bridge-server.test.cjs'
];

for (const file of excluded) {
  test('credential-bearing GitHub bridge remains excluded: ' + file, () => {
    assert.equal(fs.existsSync(path.join(__dirname, file)), false);
  });
}
