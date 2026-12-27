'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { signArchiveFile, verifyArchiveFile } = require('./archive-attestation-cli.cjs');

test('Windows DPAPI archive CLI signs, verifies and detects tampering without claiming trusted time',
  { skip: process.platform !== 'win32' }, async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-archive-attestation-'));
    const previousLocalAppData = process.env.LOCALAPPDATA;
    process.env.LOCALAPPDATA = root;
    t.after(() => {
      if (previousLocalAppData === undefined) delete process.env.LOCALAPPDATA;
      else process.env.LOCALAPPDATA = previousLocalAppData;
      fs.rmSync(root, { recursive: true, force: true });
    });

    const archivePath = path.join(root, 'backup.hfarchive');
    const attestationPath = path.join(root, 'backup.attestation.json');
    const registryPath = path.join(root, 'trusted-keys.json');
    fs.writeFileSync(archivePath, Buffer.from('deterministic test archive bytes'));
    const signed = await signArchiveFile(archivePath, {
      registryPath, attestationPath, senderId: 'archive-test-owner', chainId: 'archive-test-chain'
    });
    assert.equal(signed.trustedTime, false);
    assert.equal(fs.existsSync(attestationPath), true);

    const registryText = fs.readFileSync(registryPath, 'utf8');
    assert.doesNotMatch(registryText, /BEGIN PRIVATE KEY/);
    const verified = verifyArchiveFile(archivePath, attestationPath, { registryPath });
    assert.equal(verified.ok, true);
    assert.equal(verified.authorshipVerified, true);
    assert.equal(verified.trustedTime, false);

    fs.writeFileSync(archivePath, Buffer.from('tampered archive bytes'));
    const tampered = verifyArchiveFile(archivePath, attestationPath, { registryPath });
    assert.equal(tampered.ok, false);
  });
