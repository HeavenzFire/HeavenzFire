'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HANDLE = /^[0-9a-f-]{36}$/i;
const POWERSHELL = "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; " +
  "$inputText=[Console]::In.ReadToEnd(); $obj=ConvertFrom-Json -InputObject $inputText; " +
  "$bytes=[Convert]::FromBase64String([string]$obj.data); " +
  "if($obj.action -eq 'protect'){ $result=[System.Security.Cryptography.ProtectedData]::Protect($bytes,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser) } " +
  "elseif($obj.action -eq 'unprotect'){ $result=[System.Security.Cryptography.ProtectedData]::Unprotect($bytes,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser) } " +
  "else { throw 'unsupported_dpapi_operation' }; [Console]::OpenStandardOutput().Write($result,0,$result.Length)";

function fail(code) { const error = new Error(code); error.code = code; throw error; }
function dpapi(action, bytes) {
  if (process.platform !== 'win32') fail('windows_dpapi_requires_windows');
  const encodedScript = Buffer.from(POWERSHELL, 'utf16le').toString('base64');
  const input = Buffer.from(JSON.stringify({ action, data: bytes.toString('base64') }), 'utf8');
  const result = spawnSync('powershell.exe', [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodedScript
  ], {
    input, encoding: null, windowsHide: true, maxBuffer: 1024 * 1024, timeout: 15000
  });
  input.fill(0);
  if (result.error || result.status !== 0 || !Buffer.isBuffer(result.stdout) || result.stdout.length === 0) {
    if (Buffer.isBuffer(result.stdout)) result.stdout.fill(0);
    fail('windows_dpapi_operation_failed');
  }
  const output = Buffer.from(result.stdout);
  result.stdout.fill(0);
  return output;
}

function createWindowsDpapiProvider({ keyDirectory } = {}) {
  if (process.platform !== 'win32') fail('windows_dpapi_requires_windows');
  const root = keyDirectory || (process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'HeavenzFire', 'PeerLinkKeys')
    : path.join(os.homedir(), 'AppData', 'Local', 'HeavenzFire', 'PeerLinkKeys'));
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const rootStat = fs.lstatSync(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) fail('dpapi_key_directory_not_regular_directory');

  function fileFor(handle) {
    if (typeof handle !== 'string' || !HANDLE.test(handle)) fail('dpapi_key_handle_invalid');
    return path.join(root, handle + '.dpapi');
  }

  return Object.freeze({
    storage: 'Windows DPAPI CurrentUser; encrypted private-key blobs only',
    async createKeyPair() {
      const pair = crypto.generateKeyPairSync('ed25519');
      const privateDer = pair.privateKey.export({ type: 'pkcs8', format: 'der' });
      const keyHandle = crypto.randomUUID();
      try {
        const protectedBytes = dpapi('protect', privateDer);
        const fd = fs.openSync(fileFor(keyHandle), 'wx', 0o600);
        try { fs.writeFileSync(fd, protectedBytes); fs.fsyncSync(fd); }
        finally { fs.closeSync(fd); }
        return {
          publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
          keyHandle
        };
      } finally { privateDer.fill(0); }
    },
    sign(keyHandle, bytes) {
      const encrypted = fs.readFileSync(fileFor(keyHandle));
      const privateDer = dpapi('unprotect', encrypted);
      try {
        const privateKey = crypto.createPrivateKey({ key: privateDer, format: 'der', type: 'pkcs8' });
        return crypto.sign(null, bytes, privateKey);
      } finally { privateDer.fill(0); }
    },
    async destroy(keyHandle) {
      try { fs.unlinkSync(fileFor(keyHandle)); return true; }
      catch (error) { if (error.code === 'ENOENT') return false; throw error; }
    }
  });
}

module.exports = { createWindowsDpapiProvider };
