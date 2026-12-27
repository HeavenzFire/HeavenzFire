'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const path = require('node:path');
const { indexSources } = require('./index-voice-sources.cjs');
const { createVoicePipeline, createWhisperCppAdapter, createPiperAdapter, MAX_AUDIO_BYTES } = require('./voice-pipeline.cjs');

const HOST = '127.0.0.1';
const PORT = Number(process.env.HEAVENZFIRE_VOICE_PORT || 8793);
const SOURCES = path.join(__dirname, 'sources');
const MAX_JSON_BYTES = 16 * 1024;

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  res.end(JSON.stringify(body));
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0, settled = false;
    req.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > limit && !settled) { settled = true; reject(new Error('request_body_too_large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => { if (!settled) { settled = true; resolve(Buffer.concat(chunks)); } });
    req.on('error', error => { if (!settled) { settled = true; reject(error); } });
  });
}
function readJson(req, limit) {
  return readBody(req, limit).then(buffer => {
    try {
      const value = JSON.parse(buffer.toString('utf8') || '{}');
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        const error = new Error('json_object_required');
        error.statusCode = 400;
        throw error;
      }
      return value;
    } catch (error) {
      if (!error.statusCode) error.statusCode = 400;
      throw error;
    }
  });
}
function configuredPipeline() {
  const stt = process.env.HF_WHISPER_CPP_BIN && process.env.HF_WHISPER_MODEL ? createWhisperCppAdapter() : null;
  const tts = process.env.HF_PIPER_BIN && process.env.HF_PIPER_MODEL ? createPiperAdapter() : null;
  return createVoicePipeline({ stt, tts });
}
function createServer(options = {}) {
  const pipeline = options.pipeline || configuredPipeline();
  const challenges = new Map(), captureTokens = new Map();
  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  function pruneConsent() {
    const current = now();
    for (const [key, value] of challenges) if (value.expiresAt <= current) challenges.delete(key);
    for (const [key, value] of captureTokens) if (value.expiresAt <= current) captureTokens.delete(key);
    while (challenges.size > 128) challenges.delete(challenges.keys().next().value);
    while (captureTokens.size > 128) captureTokens.delete(captureTokens.keys().next().value);
  }
  const authorizeCapture = typeof options.authorizeCapture === 'function' ? options.authorizeCapture : async req => {
    pruneConsent();
    const token = req.headers['x-hf-voice-consent'];
    if (typeof token !== 'string' || !captureTokens.has(token)) return false;
    captureTokens.delete(token);
    return true;
  };
  return http.createServer(async (req, res) => {
    const host = String(req.headers.host || '').toLowerCase();
    if (!/^(127\.0\.0\.1|localhost|\[::1\])(?::[0-9]{1,5})?$/.test(host)) {
      return send(res, 403, { ok: false, error: 'loopback_host_required' });
    }
    const origin = req.headers.origin;
    if (origin) {
      let originHost = '';
      try { originHost = new URL(origin).host.toLowerCase(); } catch { /* reject below */ }
      if (!/^(127\.0\.0\.1|localhost|\[::1\])(?::[0-9]{1,5})?$/.test(originHost)) {
        return send(res, 403, { ok: false, error: 'loopback_origin_required' });
      }
    }
    if (req.method === 'GET' && req.url === '/health') return send(res, 200, {
      ok: true, service: 'heavenzfire-local-voice', host: HOST, port: PORT,
      synthesis: pipeline.status().tts.available ? 'local_configured' : 'not_configured',
      sourcePolicy: 'local_only_no_network_fallback'
    });
    if (req.method === 'GET' && req.url === '/api/voice/status') return send(res, 200, {
      ok: true, service: 'heavenzfire-local-voice', pipeline: pipeline.status(),
      catalog: { sourceDirectory: SOURCES, state: 'available_for_inventory' },
      integrations: { digitalBrain: 'loopback_proxy_wired', avatarBody: 'viseme_callback_seam_only',
        microphoneConsent: options.authorizeCapture ? 'external_authorizer_injected' : 'short_lived_one_use_user_consent_token' }
    });
    if (req.method === 'GET' && req.url === '/api/voice/consent/challenge') {
      pruneConsent();
      const challenge = crypto.randomBytes(24).toString('base64url');
      challenges.set(challenge, { expiresAt: now() + 60000 });
      return send(res, 200, { ok: true, challenge, expiresInMs: 60000 });
    }
    if (req.method === 'POST' && req.url === '/api/voice/consent/authorize') {
      try {
        pruneConsent();
        const body = await readJson(req, 4096);
        if (body.confirmed !== true || typeof body.challenge !== 'string' || !challenges.has(body.challenge)) {
          return send(res, 403, { ok: false, error: 'explicit_capture_confirmation_required' });
        }
        challenges.delete(body.challenge);
        const token = crypto.randomBytes(32).toString('base64url');
        captureTokens.set(token, { expiresAt: now() + 30000 });
        return send(res, 200, { ok: true, token, expiresInMs: 30000, uses: 1 });
      } catch (error) { return send(res, error.statusCode || 400, { ok: false, error: error.message }); }
    }
    if (req.method === 'GET' && req.url === '/api/voice/catalog') {
      try {
        const catalog = indexSources(SOURCES);
        return send(res, 200, {
          ok: true, schema: catalog.schema, generatedAt: catalog.generatedAt,
          fileCount: catalog.fileCount, totalBytes: catalog.totalBytes,
          files: catalog.files.map(file => ({
            relativePath: file.relativePath, extension: file.extension, sizeBytes: file.sizeBytes,
            sha256: file.sha256, wav: file.wav, error: file.error
          }))
        });
      } catch (error) { return send(res, 500, { ok: false, error: String(error.message || error) }); }
    }
    if (req.method === 'POST' && req.url === '/api/voice/transcribe') {
      if (!/^audio\/wav(?:\s*;|$)/i.test(String(req.headers['content-type'] || ''))) return send(res, 415, { ok: false, error: 'Content-Type must be audio/wav' });
      try {
        const authorized = await authorizeCapture(req, { scope: 'microphone_capture', localOnly: true });
        if (authorized !== true) return send(res, 403, { ok: false, error: 'capture_consent_authorization_denied' });
        const audio = await readBody(req, MAX_AUDIO_BYTES);
        const result = await pipeline.transcribe(audio, true);
        return send(res, 200, result);
      } catch (error) {
        const message = String(error.message || error);
        return send(res, /unavailable/.test(message) ? 503 : 400, { ok: false, error: message });
      }
    }
    if (req.method === 'POST' && req.url === '/api/voice/speak') {
      if (!/^application\/json(?:\s*;|$)/i.test(String(req.headers['content-type'] || ''))) return send(res, 415, { ok: false, error: 'Content-Type must be application/json' });
      try {
        const body = JSON.parse((await readBody(req, MAX_JSON_BYTES)).toString('utf8') || '{}');
        const result = await pipeline.speak(body.text);
        return send(res, 200, { ok: true, speechId: result.speechId, audioBase64: result.audio.toString('base64'), mimeType: result.mimeType, engine: result.engine, localOnly: result.localOnly, timingsMs: result.timingsMs, visemes: result.visemes });
      } catch (error) {
        const message = String(error.message || error);
        return send(res, /unavailable/.test(message) ? 503 : 400, { ok: false, error: message });
      }
    }
    if (req.method === 'POST' && req.url === '/api/voice/playback/complete') {
      try {
        const body = JSON.parse((await readBody(req, MAX_JSON_BYTES)).toString('utf8') || '{}');
        return send(res, 200, pipeline.complete(String(body.speechId || '')));
      } catch (error) { return send(res, 400, { ok: false, error: String(error.message || error) }); }
    }
    if (req.method === 'POST' && req.url === '/api/voice/interrupt') {
      try { return send(res, 200, pipeline.interrupt('user_interrupt')); }
      catch (error) { return send(res, 500, { ok: false, error: String(error.message || error) }); }
    }
    if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'Method not allowed' });
    return send(res, 404, { ok: false, error: 'Not found' });
  });
}
if (require.main === module) {
  const server = createServer();
  server.listen(PORT, HOST, () => process.stdout.write('HeavenzFire local voice listening on http://' + HOST + ':' + PORT + '\n'));
}
module.exports = { createServer, HOST, PORT };
