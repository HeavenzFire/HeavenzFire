'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '..', '..');
const quarantinedPaths = [
  'glyph_leach_defense.py',
  'glyph_leach_spore.py',
  'hard_error_diagnostic.ps1',
  'sovereign_baseline_synchronization.ps1',
  'final_sovereignty_protocol.ps1',
  'sovereign-launch-resolver.ps1'
];

test('legacy Error Logic-adjacent executable artifacts remain absent from the active source tree', () => {
  for (const relativePath of quarantinedPaths) {
    assert.equal(fs.existsSync(path.join(repoRoot, relativePath)), false, relativePath + ' must remain quarantined');
  }
});

test('historical notices do not retain runnable Glyph Leach or launcher command examples', () => {
  const glyphNotice = fs.readFileSync(path.join(repoRoot, 'glyph_leach_documentation.md'), 'utf8');
  const launcherNotice = fs.readFileSync(path.join(repoRoot, 'SOVEREIGN_LAUNCH_FIX_GUIDE.md'), 'utf8');
  const phaseNotice = fs.readFileSync(path.join(repoRoot, 'phase6-sovereignty-handoff.md'), 'utf8');
  assert.match(glyphNotice, /historical quarantine notice/i);
  assert.match(launcherNotice, /historical quarantine notice/i);
  assert.match(phaseNotice, /historical quarantine notice/i);
  assert.doesNotMatch(glyphNotice, /python\s+glyph_leach_(?:defense|spore)\.py/i);
  assert.doesNotMatch(launcherNotice, /Set-ExecutionPolicy|sovereign-launch\.ps1/i);
  assert.doesNotMatch(phaseNotice, /Invoke-Phase6SovereigntyHandoff/i);
});
