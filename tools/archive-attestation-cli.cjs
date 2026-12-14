'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createArchiveAttestation, verifyArchiveAttestation } = require('../UnifiedField/QuantumLab/archive-attestation.cjs');
const { PeerLinkKeyRegistry, PeerLinkTrustStore } = require('../UnifiedField/PeerLink/peerlink-key-registry.cjs');
const { createWindowsDpapiProvider } = require('../UnifiedField/PeerLink/windows-dpapi-provider.cjs');
const { parseStrictJson } = require('../UnifiedField/QuantumLab/signed-packet-auth.cjs');

function readRegularFile(filePath, maxBytes = 1024 * 1024 * 1024) {
  const absolute = path.resolve(filePath);
  const stat = fs.lstatSync(absolute);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > maxBytes) throw new Error('archive_file_invalid_or_too_large');
  return { absolute, bytes: fs.readFileSync(absolute) };
}

async function signArchiveFile(archivePath, options = {}) {
  if (process.platform !== 'win32') throw new Error('archive_signing_requires_windows_dpapi');
  const { absolute, bytes } = readRegularFile(archivePath);
  const senderId = options.senderId || process.env.HF_PEERLINK_SENDER_ID || 'archive-owner';
  const chainId = options.chainId || 'heavenzfire-archive-attestation';
  const registryPath = options.registryPath || process.env.HF_PEERLINK_KEY_REGISTRY_PATH ||
    path.join(process.env.LOCALAPPDATA || process.cwd(), 'HeavenzFire', 'PeerLink', 'trusted-keys.json');
  const registry = new PeerLinkKeyRegistry({ filePath: registryPath, custodyProvider: createWindowsDpapiProvider() });
  try {
    let key = registry.getActiveKey({ senderId, chainId });
    if (!key) key = await registry.rotate({ senderId, chainId });
    const attestation = createArchiveAttestation({
      archiveBytes: bytes, signerId: senderId, keyId: key.keyId,
      createdAt: new Date().toISOString(),
      sign: message => registry.signDetached({ senderId, chainId, keyId: key.keyId, bytes: message }).signature
    });
    const destination = options.attestationPath || absolute + '.attestation.json';
    const fd = fs.openSync(destination, 'wx', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify(attestation) + '\n'); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    return { archive: absolute, attestation: destination, signerId: senderId, keyId: key.keyId, trustedTime: false };
  } finally { registry.close(); bytes.fill(0); }
}

function verifyArchiveFile(archivePath, attestationPath, options = {}) {
  const { absolute, bytes } = readRegularFile(archivePath);
  const attestationFile = readRegularFile(attestationPath || absolute + '.attestation.json', 1024 * 1024);
  const attestation = parseStrictJson(attestationFile.bytes.toString('utf8'));
  const registryPath = options.registryPath || process.env.HF_PEERLINK_KEY_REGISTRY_PATH ||
    path.join(process.env.LOCALAPPDATA || process.cwd(), 'HeavenzFire', 'PeerLink', 'trusted-keys.json');
  const trustStore = new PeerLinkTrustStore({ filePath: registryPath });
  try {
    const result = verifyArchiveAttestation({ archiveBytes: bytes, attestation, keyring: trustStore.keyring() });
    return { ...result, archive: absolute, attestation: attestationFile.absolute, trustedTime: false };
  } finally { bytes.fill(0); attestationFile.bytes.fill(0); }
}

async function main(argv = process.argv.slice(2)) {
  const [command, archivePath, attestationPath] = argv;
  if (!archivePath || !['sign', 'verify'].includes(command)) {
    throw new Error('usage: node tools/archive-attestation-cli.cjs sign <archive> | verify <archive> [attestation]');
  }
  const result = command === 'sign'
    ? await signArchiveFile(archivePath, { attestationPath })
    : verifyArchiveFile(archivePath, attestationPath);
  process.stdout.write(JSON.stringify(result) + '\n');
  if (result.ok === false) process.exitCode = 1;
}

if (require.main === module) main().catch(error => {
  process.stderr.write(JSON.stringify({ error: error.code || 'archive_attestation_failed', message: error.message }) + '\n');
  process.exitCode = 1;
});

module.exports = { signArchiveFile, verifyArchiveFile, main };
