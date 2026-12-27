'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { createServer } = require('./voice-service.cjs');
const { createVoicePipeline } = require('./voice-pipeline.cjs');

function wav() {
  const b = Buffer.alloc(44);
  b.write('RIFF', 0); b.writeUInt32LE(36, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(0, 40);
  return b;
}

async function rawStatus(port, hostHeader, requestPath = '/health') {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    let response = '';
    socket.setTimeout(3000, () => socket.destroy(new Error('raw_http_timeout')));
    socket.on('connect', () => socket.write(
      'GET ' + requestPath + ' HTTP/1.1\r\nHost: ' + hostHeader + '\r\nConnection: close\r\n\r\n'
    ));
    socket.on('data', chunk => { response += chunk.toString('latin1'); });
    socket.on('end', () => {
      const match = response.match(/^HTTP\/1\.[01] ([0-9]{3})/);
      if (!match) return reject(new Error('raw_http_status_missing'));
      resolve(Number(match[1]));
    });
    socket.on('error', reject);
  });
}

async function withServer(pipeline, fn, options = {}) {
  const server = createServer({ pipeline, ...options });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await fn('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

test('voice service reports missing local engines honestly and keeps text fallback', async () => {
  await withServer(createVoicePipeline(), async base => {
    const health = await (await fetch(base + '/health')).json();
    assert.equal(health.ok, true);
    assert.equal(health.synthesis, 'not_configured');
    const status = await (await fetch(base + '/api/voice/status')).json();
    assert.equal(status.pipeline.networkFallback, false);
    assert.equal(status.pipeline.textFallback, true);
    assert.equal(status.integrations.digitalBrain, 'loopback_proxy_wired');
    const catalog = await (await fetch(base + '/api/voice/catalog')).json();
    assert.equal(catalog.ok, true);
    const denied = await fetch(base + '/api/voice/status', { method: 'POST' });
    assert.equal(denied.status, 405);
  });
});

test('transcription endpoint enforces consent and audio content type', async () => {
  let calls = 0;
  const pipeline = createVoicePipeline({ stt: { async transcribe() { calls++; return { text: 'recognized words' }; } } });
  await withServer(pipeline, async base => {
    const denied = await fetch(base + '/api/voice/transcribe', { method: 'POST', headers: { 'Content-Type': 'audio/wav', 'X-HF-Voice-Consent': 'capture' }, body: wav() });
    assert.equal(denied.status, 403);
    const wrongType = await fetch(base + '/api/voice/transcribe', { method: 'POST', headers: { 'X-HF-Voice-Consent': 'capture', 'Content-Type': 'application/octet-stream' }, body: wav() });
    assert.equal(wrongType.status, 415);
    const challengeResponse = await fetch(base + '/api/voice/consent/challenge');
    const challenge = await challengeResponse.json();
    const unauthorized = await fetch(base + '/api/voice/consent/authorize', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challenge: challenge.challenge, confirmed: false }) });
    assert.equal(unauthorized.status, 403);
    const authorization = await fetch(base + '/api/voice/consent/authorize', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challenge: challenge.challenge, confirmed: true }) });
    const grant = await authorization.json();
    assert.equal(authorization.status, 200);
    const accepted = await fetch(base + '/api/voice/transcribe', { method: 'POST', headers: { 'X-HF-Voice-Consent': grant.token, 'Content-Type': 'audio/wav' }, body: wav() });
    const result = await accepted.json();
    assert.equal(accepted.status, 200);
    assert.equal(result.transcript, 'recognized words');
    assert.equal(result.actionAuthorization, 'not_granted');
    const replay = await fetch(base + '/api/voice/transcribe', { method: 'POST', headers: { 'X-HF-Voice-Consent': grant.token, 'Content-Type': 'audio/wav' }, body: wav() });
    assert.equal(replay.status, 403);
    assert.equal(calls, 1);
  });
});

test('speech endpoint returns local WAV; interrupt endpoint is safe when idle', async () => {
  const pipeline = createVoicePipeline({ tts: { kind: 'fake-local', async synthesize() { return { audio: wav(), engine: 'fake-local' }; } } });
  await withServer(pipeline, async base => {
    const response = await fetch(base + '/api/voice/speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Hello Sophia' }) });
    const result = await response.json();
    assert.equal(response.status, 200);
    assert.equal(result.localOnly, true);
    assert.equal(Buffer.from(result.audioBase64, 'base64').equals(wav()), true);
    const completed = await (await fetch(base + '/api/voice/playback/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ speechId: result.speechId }) })).json();
    assert.equal(completed.completed, true);
    const interrupted = await (await fetch(base + '/api/voice/interrupt', { method: 'POST' })).json();
    assert.equal(interrupted.interrupted, false);
  });
});


test('voice service rejects DNS-rebinding Host headers and remote browser Origins', async () => {
  const pipeline = createVoicePipeline();
  await withServer(pipeline, async base => {
    const port = Number(new URL(base).port);
    assert.equal(await rawStatus(port, 'attacker.example'), 403);
    const badOrigin = await fetch(base + '/health', { headers: { Origin: 'https://attacker.example' } });
    assert.equal(badOrigin.status, 403);
    const localOrigin = await fetch(base + '/health', { headers: { Origin: 'http://127.0.0.1:8797' } });
    assert.equal(localOrigin.status, 200);
  });
});
