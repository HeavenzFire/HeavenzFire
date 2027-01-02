'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createMicroSandbox, validateImage, MAX_OUTPUT_BYTES } = require('../MicroSandbox/docker-sandbox.cjs');
const { canonicalJson, attestationPayload } = require('./adapter-loader.cjs');

const RUNNER_SOURCE = `'use strict';
const fs = require('node:fs');
const path = require('node:path');
async function main() {
  const inputPath = process.argv[2];
  if (!inputPath || path.basename(inputPath) !== 'task.json') throw new Error('sandbox_input_path_invalid');
  const input = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  const adapterPath = path.join(path.dirname(inputPath), 'adapter.cjs');
  const adapter = require(adapterPath);
  if (!adapter || typeof adapter.invoke !== 'function') throw new Error('sandbox_adapter_entrypoint_invalid');
  const result = await adapter.invoke(input.arguments, input.context);
  const output = JSON.stringify({ ok: true, result });
  if (Buffer.byteLength(output, 'utf8') > input.maxOutputBytes) throw new Error('sandbox_adapter_output_limit_exceeded');
  process.stdout.write(output + String.fromCharCode(10));
}
main().catch(error => {
  process.stdout.write(JSON.stringify({ ok: false, error: { name: String(error.name || 'Error'), message: String(error.message || error).slice(0, 1000) } }) + String.fromCharCode(10));
  process.exitCode = 1;
});
`;

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function safeContext(context, toolId) {
  const source = context && typeof context === 'object' && !Array.isArray(context) ? context : {};
  return {
    toolId,
    invocationId: typeof source.invocationId === 'string' ? source.invocationId.slice(0, 128) : null,
    scopes: Array.isArray(source.scopes) ? source.scopes.filter(x => typeof x === 'string').slice(0, 32) : []
  };
}

function createMicroSandboxAdapterHost(options = {}) {
  const image = validateImage(options.image || process.env.HF_MICROSANDBOX_IMAGE || '');
  const sandbox = options.sandbox || createMicroSandbox({ image });
  const signingPrivateKey = options.signingPrivateKey;
  const now = options.now || (() => Date.now());
  if (!signingPrivateKey) throw new TypeError('sandbox_attestation_signing_key_required');
  if (!sandbox || typeof sandbox.run !== 'function') throw new TypeError('microsandbox_executor_invalid');

  return Object.freeze({
    async start(request) {
      if (!request || request.network?.mode !== 'deny' || request.network?.dns !== 'deny' ||
          request.filesystem?.mode !== 'read-only' ||
          !Array.isArray(request.filesystem?.writablePaths) || request.filesystem.writablePaths.length !== 0 ||
          request.environment?.inherit !== false ||
          !Array.isArray(request.environment?.allow) || request.environment.allow.length !== 0 ||
          request.sandboxProfile !== 'microsandbox-node-worker-v1') {
        throw new Error('microsandbox_policy_request_rejected');
      }
      if (!Number.isInteger(request.limits?.timeoutMs) || request.limits.timeoutMs < 1000 || request.limits.timeoutMs > 120000 ||
          !Number.isInteger(request.limits?.outputBytes) || request.limits.outputBytes < 1 || request.limits.outputBytes > MAX_OUTPUT_BYTES) {
        throw new Error('microsandbox_limits_invalid');
      }

      const sourceStat = await fs.lstat(request.artifactPath);
      if (!sourceStat.isFile() || sourceStat.isSymbolicLink() || sourceStat.nlink > 1 || sourceStat.size > 8 * 1024 * 1024) {
        throw new Error('microsandbox_artifact_rejected');
      }
      const sourceBytes = await fs.readFile(request.artifactPath);
      if (sha256(sourceBytes) !== request.artifactDigest) throw new Error('microsandbox_artifact_digest_mismatch');

      const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'hf-adapter-sandbox-'));
      let closed = false;
      try {
        const adapterPath = path.join(workspace, 'adapter.cjs');
        const runnerPath = path.join(workspace, 'runner.cjs');
        const inputPath = path.join(workspace, 'task.json');
        await fs.writeFile(adapterPath, sourceBytes, { flag: 'wx', mode: 0o444 });
        await fs.writeFile(runnerPath, RUNNER_SOURCE, { flag: 'wx', mode: 0o444 });
        const stagedBytes = await fs.readFile(adapterPath);
        if (sha256(stagedBytes) !== request.artifactDigest) throw new Error('microsandbox_staged_artifact_digest_mismatch');

        const preflight = await sandbox.run({
          workspace,
          profile: 'node-check',
          paths: ['adapter.cjs'],
          timeoutMs: request.limits.timeoutMs
        });
        if (!preflight || preflight.passed !== true || preflight.exitCode !== 0 ||
            preflight.isolation !== 'docker-container-network-disabled-readonly-staged-workspace' ||
            preflight.image !== image) {
          throw new Error('microsandbox_preflight_failed');
        }

        const attestation = {
          adapterDigest: request.artifactDigest,
          sandboxProfile: request.sandboxProfile,
          sandboxImage: image,
          isolationPolicy: 'docker-network-none-readonly-rootfs-cap-drop-all-no-new-privileges-nonroot-v1',
          egressMode: 'deny',
          filesystemMode: 'read-only',
          networkIsolation: true,
          hostVersion: 'heavenzfire-microsandbox-adapter-host/1',
          issuedAt: now(),
          expiresAt: now() + 60 * 1000
        };
        attestation.signature = crypto.sign(null, Buffer.from(canonicalJson(attestationPayload(attestation))), signingPrivateKey).toString('base64url');

        return Object.freeze({
          attestation: Object.freeze(attestation),
          async invoke(args, context) {
            if (closed) throw new Error('microsandbox_session_closed');
            const task = {
              arguments: args,
              context: safeContext(context, request.toolId),
              maxOutputBytes: request.limits.outputBytes
            };
            const taskBytes = Buffer.from(JSON.stringify(task));
            if (taskBytes.length > 64 * 1024) throw new Error('microsandbox_input_limit_exceeded');
            await fs.writeFile(inputPath, taskBytes, { flag: 'w', mode: 0o444 });
            const result = await sandbox.run({
              workspace,
              profile: 'node-worker',
              paths: ['runner.cjs'],
              inputPath: 'task.json',
              timeoutMs: request.limits.timeoutMs
            });
            if (!result || result.isolation !== 'docker-container-network-disabled-readonly-staged-workspace' ||
                result.image !== image) {
              throw new Error('microsandbox_invocation_invalid_result');
            }
            if (result.passed !== true || result.exitCode !== 0) {
              let detail = '';
              try {
                const failure = JSON.parse(String(result.stdout || '').trim());
                detail = String(failure?.error?.message || '');
              } catch {}
              if (!detail && result.stderr) detail = String(result.stderr).slice(0, 500);
              detail = detail.replace(/[\\r\\n\\t]/g, ' ').slice(0, 500);
              throw new Error('microsandbox_invocation_failed:' + (detail || ('exit_' + result.exitCode)));
            }
            if (Buffer.byteLength(String(result.stdout || ''), 'utf8') > request.limits.outputBytes) {
              throw new Error('microsandbox_output_limit_exceeded');
            }
            let output;
            try { output = JSON.parse(String(result.stdout || '').trim()); }
            catch { throw new Error('microsandbox_output_invalid_json'); }
            if (!output || output.ok !== true || !Object.prototype.hasOwnProperty.call(output, 'result')) {
              throw new Error('microsandbox_adapter_failed:' + String(output?.error?.message || 'invalid_result'));
            }
            return output.result;
          },
          async close() {
            if (closed) return;
            closed = true;
            await fs.rm(workspace, { recursive: true, force: true });
          }
        });
      } catch (error) {
        await fs.rm(workspace, { recursive: true, force: true });
        throw error;
      }
    }
  });
}

module.exports = { createMicroSandboxAdapterHost, RUNNER_SOURCE, safeContext, sha256 };
