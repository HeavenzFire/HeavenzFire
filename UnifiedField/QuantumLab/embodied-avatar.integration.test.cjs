'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const net = require('node:net');
const os = require('node:os');
const { spawn } = require('node:child_process');

const root = __dirname;
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

test('Digital Brain inline JavaScript parses as executable JavaScript', () => {
  const html = read('HeavenzFire-DigitalBrain.html');
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length > 0, 'Digital Brain page must include its runtime script');
  for (const script of scripts) assert.doesNotThrow(() => new vm.Script(script[1]));
});

test('camera uses the same-origin Digital Brain proxy rather than a cross-origin frame request', () => {
  const html = read('HeavenzFire-DigitalBrain.html');
  assert.match(html, /getUserMedia/);
  assert.match(html, /fetch\('\/api\/vision\/analyze'/);
  assert.doesNotMatch(html, /fetch\('http:\/\/127\.0\.0\.1:11802\/analyze'/);
  assert.match(html, /NotFoundError/);
  assert.match(html, /NotAllowedError/);
});

test('Digital Brain exposes bounded loopback-only vision proxy endpoints', () => {
  const server = read('HeavenzFire-DigitalBrain-Server.cjs');
  assert.match(server, /\/api\/vision\/health/);
  assert.match(server, /\/api\/vision\/analyze/);
  assert.match(server, /127\.0\.0\.1:11802\/analyze/);
  assert.match(server, /bytes>262144/);
  assert.match(server, /Content-Type must be image\/jpeg/);
});

test('Digital Brain proxies movement and observations to the actual Avatar Body service', () => {
  const server = read('HeavenzFire-DigitalBrain-Server.cjs');
  const html = read('HeavenzFire-DigitalBrain.html');
  assert.match(server, /state\|events\|observations/);
  assert.match(server, /move\|perception\|hardware-status/);
  assert.match(server, /req\.url\.replace/);
  assert.match(server, /via:'digital-brain-body-proxy'/);
  assert.match(html, /fetch\('\/api\/body\/move'/);
  assert.match(html, /fetch\('\/api\/body\/perception'/);
  assert.match(html, /refreshBodyState/);
  assert.match(html, /syncBody\(\)/);
});

test('Unified Field dashboard embeds the Digital Brain and starts Avatar Body', () => {
  const html = read('UnifiedField-Dashboard.html');
  const server = read('UnifiedField-Dashboard-Server.cjs');
  const launcher = read('Start-UnifiedFieldDashboard.ps1');
  assert.match(html, /id="avatarFrame"/);
  assert.match(html, /http:\/\/127\.0\.0\.1:8797\//);
  assert.match(html, /avatarVisionState/);
  assert.match(server, /\/api\/avatar\/vision-health/);
  assert.match(launcher, /AvatarBody\\avatar-body-server\.cjs/);
  assert.match(launcher, /127\.0\.0\.1:8799\/health/);
});

test('avatar speech output follows assistant replies and scales the canvas for device pixel ratio', () => {
  const html = read('HeavenzFire-DigitalBrain.html');
  assert.match(html, /avatar\.voice&&'speechSynthesis'in window/);
  assert.match(html, /speechSynthesis\.speak\(new SpeechSynthesisUtterance\(text\)\)/);
  assert.match(html, /devicePixelRatio/);
});

test('Digital Heart is an event counter and animation, never a biological-rate display', () => {
  const server = read('HeavenzFire-DigitalBrain-Server.cjs');
  const html = read('HeavenzFire-DigitalBrain.html');
  assert.match(server, /digitalHeart:\{mode:'software-event-pulse',biological:false,pulseCount:digitalPulseCount,lastPulseAt:lastDigitalPulseAt\}/);
  assert.match(server, /digitalPulseCount\+\+;lastDigitalPulseAt=new Date\(\)\.toISOString\(\)/);
  assert.match(html, /id="pulsecount">0 PULSES/);
  assert.match(html, /aria-label="Software event pulse"/);
  assert.match(html, /pulseCount>lastHeartPulseCount/);
  assert.match(html, /heart\.classList\.add\('pulse'\)/);
  assert.doesNotMatch(html, /\bBPM\b/);
  assert.match(html, /SOFTWARE SIGNAL · NOT BIOLOGICAL/);
});


async function reservePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

async function waitForHealth(url, child, label) {
  const deadline = Date.now() + 8000;
  let lastError;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(label + ' exited before becoming healthy (code ' + child.exitCode + ')');
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(500) });
      if (response.ok) {
        const body = await response.json();
        if (body.ok) return body;
      }
    } catch (error) {
      lastError = error;
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error(label + ' did not become healthy: ' + String(lastError || 'health timeout'));
}

async function requestJson(url, method = 'GET', body) {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(2500)
  });
  const payload = await response.json();
  assert.equal(response.ok, true, method + ' ' + url + ' returned HTTP ' + response.status + ': ' + JSON.stringify(payload));
  return payload;
}

test('live Digital Brain ↔ Avatar Body runtime carries perception, movement, and software pulse end to end', { timeout: 20000 }, async t => {
  const bodyPort = await reservePort();
  const brainPort = await reservePort();
  assert.notEqual(bodyPort, brainPort, 'test services must use distinct ports');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'heavenzfire-brain-body-'));
  const body = spawn(process.execPath, [path.join(root, '..', 'AvatarBody', 'avatar-body-server.cjs')], {
    cwd: root,
    stdio: 'ignore',
    env: { ...process.env, HEAVENZFIRE_AVATAR_BODY_PORT: String(bodyPort) }
  });
  const brain = spawn(process.execPath, [path.join(root, 'HeavenzFire-DigitalBrain-Server.cjs')], {
    cwd: root,
    stdio: 'ignore',
    env: {
      ...process.env,
      HEAVENZFIRE_DIGITAL_BRAIN_PORT: String(brainPort),
      HEAVENZFIRE_AVATAR_BODY_PORT: String(bodyPort),
      HEAVENZFIRE_DIGITAL_BRAIN_DATA_DIR: dataDir
    }
  });
  t.after(async () => {
    for (const child of [brain, body]) {
      if (child.exitCode === null) child.kill('SIGTERM');
    }
    await new Promise(resolve => setTimeout(resolve, 100));
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const base = 'http://127.0.0.1:' + brainPort;
  await waitForHealth('http://127.0.0.1:' + bodyPort + '/health', body, 'Avatar Body');
  const health = await waitForHealth(base + '/api/health', brain, 'Digital Brain');
  assert.equal(health.graphNodes, 64);
  assert.ok(health.graphEdges > 0);

  const initial = await requestJson(base + '/api/body/state');
  assert.equal(initial.via, 'digital-brain-body-proxy');
  assert.equal(initial.state.mode, 'emulated');
  assert.equal(initial.state.safety.physicalActuationEnabled, false);
  assert.equal(initial.state.hardware.camera, 'not_connected');

  const moved = await requestJson(base + '/api/body/move', 'POST', {
    delta: { x: 0.1, y: 0.1, z: -0.1 },
    turn: { yaw: 5 },
    source: 'integration-test'
  });
  assert.equal(moved.ok, true);
  assert.equal(moved.mode, 'emulated');
  assert.deepEqual(moved.state.pose.position, { x: 0.1, y: 0.1, z: -0.1 });
  assert.equal(moved.physicalActuation, false);

  const sensed = await requestJson(base + '/api/sense', 'POST', {
    observation: 'integration test confirms local brain receives a body observation',
    source: 'integration-test',
    metrics: { vision: false, x: 10, y: 20, scene: 'conformance' }
  });
  assert.equal(sensed.accepted, true);
  assert.ok(sensed.bodyObservation && sensed.bodyObservation.id, 'the same Brain sensory request must be acknowledged by Avatar Body');
  assert.equal(sensed.bodyObservation.sensorId.startsWith('brain-sense-'), true);
  assert.equal(sensed.bodyObservation.data.observation, 'integration test confirms local brain receives a body observation');
  assert.equal(sensed.state.sensory.connected, true);
  assert.ok(sensed.state.digitalHeart.pulseCount >= 1);
  assert.equal(sensed.state.digitalHeart.biological, false);

  const finalBody = await requestJson(base + '/api/body/state');
  assert.equal(finalBody.state.perception.observationCount, 1);
  const bodyObservations = await requestJson(base + '/api/body/observations?limit=10');
  assert.ok(bodyObservations.observations.some(item => item.id === sensed.bodyObservation.id && item.data.observation === 'integration test confirms local brain receives a body observation'));
  assert.deepEqual(finalBody.state.pose.position, { x: 0.1, y: 0.1, z: -0.1 });
  const events = await requestJson(base + '/api/body/events');
  assert.ok(events.events.some(event => event.type === 'perception.observed'));
  assert.ok(events.events.some(event => event.type === 'motion.emulated'));
});
