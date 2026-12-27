'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}
async function waitForHealth(url, child, stderr) {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) throw new Error('avatar_body_server_exited: ' + stderr());
    try {
      const response = await fetch(url + '/health');
      if (response.ok) return response.json();
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('avatar_body_server_start_timeout: ' + stderr());
}

test('HTTP API exposes canonical identities and isolates each agent body', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-avatar-server-'));
  const port = await freePort();
  const base = 'http://127.0.0.1:' + port;
  let output = '';
  const child = spawn(process.execPath, [path.join(__dirname, 'avatar-body-server.cjs')], {
    env: {
      ...process.env,
      HEAVENZFIRE_AVATAR_BODY_PORT: String(port),
      HEAVENZFIRE_STATE_ROOT: root,
      HEAVENZFIRE_AGENT_EMBODIMENTS: path.join(root, 'agent-embodiments.json')
    },
    stdio: ['ignore', 'ignore', 'pipe']
  });
  child.stderr.on('data', chunk => { output += chunk.toString(); });
  t.after(async () => {
    if (child.exitCode === null) child.kill();
    await new Promise(resolve => {
      if (child.exitCode !== null) return resolve();
      child.once('exit', resolve);
      setTimeout(resolve, 1500);
    });
    fs.rmSync(root, { recursive: true, force: true });
  });

  const health = await waitForHealth(base, child, () => output);
  assert.equal(health.agentCount, 16);
  assert.equal(health.physicalActuationEnabled, false);

  const agentsResponse = await fetch(base + '/api/agents');
  const agents = await agentsResponse.json();
  assert.equal(agentsResponse.status, 200);
  assert.equal(agents.agents.length, 16);
  assert.ok(agents.agents.some(agent => agent.agentId === 'architect'));
  assert.ok(agents.agents.some(agent => agent.agentId === 'planner'));

  const deniedMove = await fetch(base + '/api/move', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ agentId: 'architect', delta: { x: 0.2 } })
  });
  assert.equal(deniedMove.status, 400);
  const deniedResult = await deniedMove.json();
  assert.equal(deniedResult.ok, false);
  const unchanged = await (await fetch(base + '/api/state?agentId=architect')).json();
  assert.equal(unchanged.state.pose.position.x, 0);

  const moved = await fetch(base + '/api/move', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ agentId: 'architect', delta: { x: 0.2 }, userConfirmed: true })
  });
  assert.equal(moved.status, 200);
  const architect = await (await fetch(base + '/api/state?agentId=architect')).json();
  const planner = await (await fetch(base + '/api/state?agentId=planner')).json();
  assert.equal(architect.state.pose.position.x, 0.2);
  assert.equal(planner.state.pose.position.x, 0);

  const cognitionResponse = await fetch(base + '/api/agents/architect/cognition');
  const cognition = await cognitionResponse.json();
  assert.equal(cognitionResponse.status, 200);
  assert.equal(cognition.cognition.tick, 1);
  assert.equal(cognition.descriptor.learnedWeights, false);
  const unknownCognition = await fetch(base + '/api/agents/not-registered/cognition');
  assert.equal(unknownCognition.status, 404);

  const observed = await fetch(base + '/api/perception', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ agentId: 'planner', sensorId: 'camera.front', type: 'visual', data: { scene: 'test' } })
  });
  assert.equal(observed.status, 201);
  const plannerObservations = await (await fetch(base + '/api/observations?agentId=planner')).json();
  const architectObservations = await (await fetch(base + '/api/observations?agentId=architect')).json();
  assert.equal(plannerObservations.observations.length, 1);
  assert.equal(architectObservations.observations.length, 0);

  const sensoryStateResponse = await fetch(base + '/api/sensory/state');
  const sensoryState = await sensoryStateResponse.json();
  assert.equal(sensoryStateResponse.status, 200);
  assert.equal(sensoryState.state.mode, 'emulation');
  assert.equal(sensoryState.state.privacy.rawAudioPersisted, false);
  assert.equal(sensoryState.state.privacy.rawVideoPersisted, false);
  assert.equal(sensoryState.state.privacy.networkTransmission, 'none_by_core');

  const sensoryObservation = await fetch(base + '/api/sensory/observe', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ modality: 'vision', sensorId: 'camera.fixture', value: { scene: 'fixture' }, unit: 'normalized_feature', source: 'emulation' })
  });
  assert.equal(sensoryObservation.status, 201);
  const fusion = await fetch(base + '/api/sensory/fuse', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
  });
  assert.equal(fusion.status, 200);
  assert.ok((await fusion.json()).fusion.availableModalities.includes('vision'));

  const unknown = await fetch(base + '/api/state?agentId=not-registered');
  assert.equal(unknown.status, 404);
  const malformed = await fetch(base + '/api/move', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ agentId: 42, delta: { x: 0.1 } })
  });
  assert.equal(malformed.status, 400);
});
