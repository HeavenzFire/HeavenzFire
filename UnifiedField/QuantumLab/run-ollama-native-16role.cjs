'use strict';

// Native Ollama adapter for the 16-role DAG.
// Uses a bounded context and batch size, and unloads the model after each call
// to reduce peak RAM pressure on this 7.4 GB host.
const fs = require('node:fs');
const path = require('node:path');
const { runSixteenRoleField } = require('./sixteen-role-orchestrator.cjs');

const endpoint = 'http://127.0.0.1:11434';
const model = process.env.HF_OLLAMA_MODEL || 'gemma3:1b';
const contextTokens = 1024;
const batchTokens = 128;
const maxTokens = 320;
const goal = process.argv.slice(2).join(' ').trim();

if (!goal) {
  process.stderr.write('Usage: node run-ollama-native-16role.cjs "goal"\n');
  process.exitCode = 2;
} else {
  async function invoke(request) {
    const started = Date.now();
    const messages = [];
    if (request.systemPrompt) messages.push({ role: 'system', content: request.systemPrompt });
    messages.push({ role: 'user', content: request.prompt });

    const response = await fetch(endpoint + '/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: request.model,
        stream: false,
        think: false,
        keep_alive: 0,
        messages,
        options: {
          num_ctx: contextTokens,
          num_batch: batchTokens,
          num_predict: request.maxTokens,
          temperature: request.temperature
        }
      })
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = payload.error || 'no provider error detail';
      throw new Error('Ollama native HTTP ' + response.status + ': ' + String(detail).slice(0, 300));
    }
    const output = payload && payload.message && payload.message.content;
    if (typeof output !== 'string' || !output.trim()) {
      throw new Error('Ollama native returned empty output');
    }
    return {
      response: output.trim(),
      finishReason: payload.done_reason === 'length' ? 'length' : 'stop',
      durationMs: Date.now() - started,
      model: payload.model || request.model
    };
  }

  async function main() {
    const result = await runSixteenRoleField({
      goal,
      endpoint,
      model,
      maxParallel: 1,
      maxTokens,
      timeoutMs: 0,
      invoke,
      onProgress(event) {
        if (event.type === 'role_started') {
          process.stdout.write('[START] ' + event.roleId + ' model=' + event.model + '\n');
        } else if (event.type === 'role_completed') {
          process.stdout.write('[PASS] ' + event.roleId + ' ' + (event.durationMs ?? '?') + 'ms\n');
        } else if (event.type === 'role_review_required') {
          process.stdout.write('[REVIEW] ' + event.roleId + ' finish=' + event.finishReason + '\n');
        } else if (event.type === 'role_repair_started') {
          process.stdout.write('[REPAIR] ' + event.roleId + '\n');
        } else if (event.type === 'role_repair_completed') {
          process.stdout.write('[REPAIR-' + (event.accepted ? 'PASS' : 'HOLD') + '] ' + event.roleId + '\n');
        } else if (event.type === 'role_failed') {
          process.stdout.write('[FAIL] ' + event.roleId + ' ' + event.error + '\n');
        } else if (event.type === 'role_blocked') {
          process.stdout.write('[BLOCKED] ' + event.roleId + ' ' + event.reason + '\n');
        }
      }
    });

    result.provider = 'ollama-native';
    result.contextTokens = contextTokens;
    result.batchTokens = batchTokens;
    result.keepAlive = 0;
    const reportDir = path.join(__dirname, 'reports');
    const runsDir = path.join(reportDir, 'runs');
    fs.mkdirSync(runsDir, { recursive: true });
    const latestPath = path.join(reportDir, 'latest-sixteen-role-run.json');
    if (fs.existsSync(latestPath)) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      fs.copyFileSync(latestPath, latestPath + '.pre-ollama-native-' + stamp + '.bak');
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const reportPath = path.join(runsDir, 'sixteen-role-ollama-native-' + stamp + '.json');
    const json = JSON.stringify(result, null, 2) + '\n';
    fs.writeFileSync(reportPath, json, { encoding: 'utf8', flag: 'wx' });
    fs.writeFileSync(latestPath, json, 'utf8');
    process.stdout.write(JSON.stringify({
      ok: result.qualityGate.passed,
      status: result.status,
      counts: result.counts,
      durationMs: Date.parse(result.finishedAt) - Date.parse(result.startedAt),
      model,
      provider: result.provider,
      contextTokens,
      batchTokens,
      maxTokens,
      qualityGate: result.qualityGate,
      report: reportPath
    }, null, 2) + '\n');
    if (!result.qualityGate.passed) process.exitCode = 1;
  }

  main().catch(error => {
    process.stderr.write(String(error && error.stack || error) + '\n');
    process.exitCode = 2;
  });
}
