'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const { spawn } = require('node:child_process');

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
  });
}
async function waitForHealth(url, child) {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error('Bridge exited before health check.');
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Temporary BrowserBridge did not become healthy.');
}

function isPidAlive(pid) {
  try { process.kill(Number(pid), 0); return true; }
  catch (error) { return error && error.code === 'EPERM'; }
}

async function waitForProcessExit(pid, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (isPidAlive(pid)) {
    if (Date.now() >= deadline) return false;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return true;
}

function waitForChildExit(child, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    let settled = false;
    let timer = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      child.removeListener('exit', finish);
      resolve();
    };
    child.once('exit', finish);
    if (child.exitCode !== null || child.signalCode !== null) return finish();
    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.removeListener('exit', finish);
      reject(new Error('Bridge did not exit after SIGTERM; temporary profile root preserved.'));
    }, timeoutMs);
  });
}

test('144A browser-run API executes approved scoped Google Chrome task and rejects unsafe requests', { timeout: 90000 }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-browser-api-test-'));
  const home = path.join(root, 'HeavenzFire');
  const tasks = path.join(home, '144A', 'tasks');
  fs.mkdirSync(tasks, { recursive: true });
  fs.writeFileSync(path.join(home, 'HeavenzFire-144A-Registry.json'), JSON.stringify({ agents:[{id:'T001',name:'Researcher',topology:'thinker'}] }));
  const taskId = 'HF-BROWSER-TEST01';
  fs.writeFileSync(path.join(tasks, taskId + '.json'), JSON.stringify({
    schema: 'heavenzfire-task-v1', id: taskId, title: 'Browser API integration test',
    goal: 'Verify an approved browser task.', status: 'Planned',
    created: new Date().toISOString(), updated: new Date().toISOString(), events: []
  }, null, 2));
  const fixture = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><head><title>HF Browser API Fixture</title></head><body><button id="go" onclick="document.getElementById(\'status\').textContent=\'clicked\'">Run</button><p id="status">ready</p></body></html>');
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  const fixturePort = fixture.address().port;
  const bridgePort = await freePort();
  const chromeExecutable = process.env.HF_CHROME_EXECUTABLE ||
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe');
  let chromePid = null;
  let chromeLaunchPassed = false;
  const bridgeStderr = [];
  const bridge = spawn(process.execPath, [path.join(__dirname, 'bridge-server.cjs')], {
    cwd: __dirname,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      HF_BROWSER_HOME: root,
      LOCALAPPDATA: root,
      TEMP: root,
      TMP: root,
      HF_CHROME_EXECUTABLE: chromeExecutable,
      HF_BROWSER_DIAGNOSTICS: '1',
      HF_BROWSER_BRIDGE_PORT: String(bridgePort),
      HF_DISABLE_BROWSER_WORKER: '1'
    }
  });
  bridge.stderr.on('data', chunk => { bridgeStderr.push(Buffer.from(chunk)); while (bridgeStderr.reduce((n, b) => n + b.length, 0) > 24000) bridgeStderr.shift(); });
  try {
    const base = 'http://127.0.0.1:' + bridgePort;
    await waitForHealth(base + '/health', bridge);
    const browserTask = {
      url: 'http://127.0.0.1:' + fixturePort + '/',
      allowedOrigins: ['http://127.0.0.1:' + fixturePort],
      actions: [{ type: 'click', selector: '#go' }],
      assertions: [
        { type: 'titleEquals', expected: 'HF Browser API Fixture' },
        { type: 'textEquals', selector: '#status', expected: 'clicked' }
      ],
      timeoutMs: 10000
    };
    const response = await fetch(base + '/api/tasks/' + taskId + '/browser-run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify({ approved: true, browserTask })
    });
    const data = await response.json();
    const launch = (data.browserResult?.launchDiagnostics || []).find(item => item.outcome === 'started');
    chromePid = launch && Number.isInteger(launch.chromePid) ? launch.chromePid : null;
    chromeLaunchPassed = data.browserResult?.status === 'PASS';
    console.log('[chrome-integration]', JSON.stringify({ chromePid, launch: (data.browserResult?.launchDiagnostics || []).map(item => ({
      attempt: item.attempt, outcome: item.outcome, durationMs: item.durationMs,
      profile: item.profilePath ? path.basename(item.profilePath) : null,
      retryReason: item.retryReason || null, error: item.error ? String(item.error).slice(0, 160) : null
    })) }));
    assert.equal(response.status, 200, JSON.stringify(data));
    assert.equal(data.browserResult.status, 'PASS');
    assert.match(data.browserResult.browser, /Google Chrome/);
    assert.equal(data.browserResult.chromeExecutable, 'chrome.exe');
    assert.equal(data.task.status, 'ReviewRequired');
    assert.equal(data.task.browserRun.status, 'PASS');
    assert.ok(data.task.events.some(x => x.event === 'BrowserTaskFinished'));

    const noApproval = await fetch(base + '/api/tasks/' + taskId + '/browser-run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify({ approved: false, browserTask })
    });
    assert.equal(noApproval.status, 403);

    const wildcard = await fetch(base + '/api/tasks/' + taskId + '/browser-run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify({ approved: true, browserTask: { ...browserTask, allowedOrigins: ['*'] } })
    });
    assert.equal(wildcard.status, 400);

    const queuedSpec = {
      url: 'http://127.0.0.1:' + fixturePort + '/',
      allowedOrigins: ['http://127.0.0.1:' + fixturePort],
      actions: [{ type: 'extractText', selector: '#status', maxChars: 100 }],
      assertions: [{ type: 'titleEquals', expected: 'HF Browser API Fixture' }],
      timeoutMs: 10000
    };
    const queued = await fetch(base + '/api/automation/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify({ approved: true, title: 'Read-only browser queue test', goal: 'Extract fixture text and verify title.', browserTask: queuedSpec })
    });
    const queuedData = await queued.json();
    assert.equal(queued.status, 202, JSON.stringify(queuedData));
    assert.equal(queuedData.task.status, 'BrowserQueued');
    assert.equal(queuedData.task.browserAutomation.approved, true);

    const denied = await fetch(base + '/api/automation/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify({ approved: false, title: 'Denied job', goal: 'Must not queue.', browserTask: queuedSpec })
    });
    assert.equal(denied.status, 403);

    const writeAction = await fetch(base + '/api/automation/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: base },
      body: JSON.stringify({ approved: true, title: 'Unsafe job', goal: 'Must be rejected.', browserTask: { ...queuedSpec, actions: [{ type: 'click', selector: '#go' }] } })
    });
    assert.equal(writeAction.status, 400);
  } finally {
    let bridgeStopped = false;
    try {
      if (bridge.exitCode === null && bridge.signalCode === null) bridge.kill();
      await waitForChildExit(bridge, 5000);
      bridgeStopped = true;
    } finally {
      await new Promise(resolve => fixture.close(resolve));
      if (bridgeStopped && chromePid !== null) {
        const chromeExited = await waitForProcessExit(chromePid, 10000);
        if (!chromeExited) throw new Error('CHROME_PROCESS_STILL_RUNNING: profile root preserved; pid=' + chromePid);
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } else if (!chromeLaunchPassed) {
        console.error('[chrome-bridge-stderr-tail]', Buffer.concat(bridgeStderr).toString('utf8').split(/\r?\n/).slice(-60).join('\n'));
        console.error('[chrome-profile-preserved-for-diagnostics]', root);
      } else if (bridgeStopped) {
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      }
    }
  }
});