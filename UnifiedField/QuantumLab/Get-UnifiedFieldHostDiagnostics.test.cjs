'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const script = fs.readFileSync(path.join(__dirname, 'Get-UnifiedFieldHostDiagnostics.ps1'), 'utf8');

test('host diagnostics collector is read-only and bounded', () => {
  assert.match(script, /ValidateRange\(1, 720\)/);
  assert.match(script, /ValidateRange\(10, 1000\)/);
  assert.match(script, /Get-BitLockerVolume/);
  assert.match(script, /Get-Tpm/);
  assert.match(script, /Confirm-SecureBootUEFI/);
  assert.match(script, /Get-WinEvent/);
  assert.match(script, /Get-FileHash/);
  assert.match(script, /Minidump/);
  assert.match(script, /MEMORY\.DMP/);
});

test('collector excludes recovery secrets and does not change encryption or TPM state', () => {
  assert.doesNotMatch(script, /manage-bde\s+-off|Disable-BitLocker|Enable-BitLocker|Clear-Tpm|Initialize-Tpm|Unlock-BitLocker|Add-BitLockerKeyProtector|Remove-BitLockerKeyProtector/i);
  assert.doesNotMatch(script, /RecoveryPassword|KeyProtector|PasswordProtector|NumericalPassword/i);
  assert.match(script, /No recovery passwords, key protectors/);
});

test('report uses a versioned schema, per-run correlation ID, UTC timestamps, and checksum', () => {
  assert.match(script, /heavenzfire\.host-diagnostics\.v1/);
  assert.match(script, /sessionId=\[guid\]::NewGuid\(\)/);
  assert.match(script, /ToString\('o'\)/);
  assert.match(script, /SHA256/);
  assert.match(script, /collectionBoundary/);
});
