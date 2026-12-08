'use strict';
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const crypto = require('node:crypto');
const { createEngine } = require('./gtie-engine.cjs');

const BASELINE_RAM_MB = Number(process.env.GTIE_MIN_FREE_RAM_MB || 800);
const MODEL = process.env.GTIE_OLLAMA_MODEL || 'qwen2.5:0.5b';
const RAW_ENDPOINT = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';
const ENDPOINT = RAW_ENDPOINT.startsWith('http://') || RAW_ENDPOINT.startsWith('https://')
  ? RAW_ENDPOINT : 'http://' + RAW_ENDPOINT;
const PROMPTS = [
  { id: 'definition', prompt: 'In one sentence, explain what a local inference engine does.' },
  { id: 'arithmetic', prompt: 'What is 17 times 23? Reply with the number only.' },
  { id: 'networking', prompt: 'What does the IPv4 loopback address 127.0.0.1 mean? Answer in one sentence.' }
];

async function callBaseline(prompt) {
  const response = await fetch(ENDPOINT.replace(/\/+$/, '') + '/api/chat', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: MODEL, stream: false, keep_alive: 0,
      messages: [{ role: 'user', content: prompt }],
      options: { num_ctx: 256, num_batch: 32, num_predict: 64, temperature: 0 }
    })
  });
  const body = await response.json();
  if (!response.ok) throw new Error('baseline_ollama_http_' + response.status);
  if (!body.message || typeof body.message.content !== 'string') throw new Error('baseline_empty_response');
  return body;
}

async function callGtie(prompt) {
  const engine = createEngine({ endpoint: ENDPOINT, model: MODEL });
  return engine.infer({
    task: prompt, prompt, contextTokens: 256, maxTokens: 64,
    temperature: 0, timeoutMs: 180000
  });
}

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

async function main() {
  const freeBeforeMb = Math.round(os.freemem() / 1048576);
  if (freeBeforeMb < BASELINE_RAM_MB) {
    throw new Error('insufficient_free_ram_mb:' + freeBeforeMb + ';required_at_least:' + BASELINE_RAM_MB);
  }
  const cases = [];
  for (const item of PROMPTS) {
    const baselineStart = performance.now();
    const baseline = await callBaseline(item.prompt);
    const baselineWallMs = performance.now() - baselineStart;
    const freeAfterBaseline = Math.round(os.freemem() / 1048576);

    const gtieStart = performance.now();
    const gtie = await callGtie(item.prompt);
    const gtieWallMs = performance.now() - gtieStart;
    const freeAfterGtie = Math.round(os.freemem() / 1048576);

    const baselineText = baseline.message.content.trim();
    const gtieText = gtie.response.trim();
    cases.push({
      id: item.id,
      promptSha256: crypto.createHash('sha256').update(item.prompt).digest('hex'),
      baseline: {
        wallMs: Number(baselineWallMs.toFixed(2)),
        modelDurationMs: Number((baseline.total_duration || 0) / 1e6),
        response: baselineText
      },
      gtie: {
        wallMs: Number(gtieWallMs.toFixed(2)),
        modelDurationMs: Number(gtie.durationMs || 0),
        response: gtieText,
        lane: gtie.lane
      },
      exactResponseMatch: baselineText === gtieText,
      memoryMb: { afterBaseline: freeAfterBaseline, afterGtie: freeAfterGtie }
    });
  }
  const baselineTimes = cases.map(item => item.baseline.wallMs);
  const gtieTimes = cases.map(item => item.gtie.wallMs);
  const report = {
    schemaVersion: 1,
    benchmark: 'matched-local-inference-baseline-vs-gtie',
    generatedAt: new Date().toISOString(),
    model: MODEL,
    endpoint: ENDPOINT,
    cases,
    summary: {
      prompts: cases.length,
      exactResponseMatches: cases.filter(item => item.exactResponseMatch).length,
      baselineMedianWallMs: median(baselineTimes),
      gtieMedianWallMs: median(gtieTimes),
      baselineMeanWallMs: Number((baselineTimes.reduce((a, b) => a + b, 0) / cases.length).toFixed(2)),
      gtieMeanWallMs: Number((gtieTimes.reduce((a, b) => a + b, 0) / cases.length).toFixed(2)),
      freeRamBeforeMb: freeBeforeMb
    },
    settings: { contextTokens: 256, batchTokens: 32, outputTokens: 64, temperature: 0, serial: true, keepAlive: 0 },
    interpretation: 'Three matched prompts are a small smoke benchmark, not a statistically powered performance or answer-quality study. The GTIE path adds routing overhead before invoking the same Ollama model. Exact response matches do not prove general quality equivalence.'
  };
  const reportPath = path.join(__dirname, 'reports', 'matched-inference-latest.json');
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  process.stdout.write(JSON.stringify({ ...report, reportPath }, null, 2) + '\n');
}
main().catch(error => { process.stderr.write('GTIE_INFERENCE_COMPARE_FAILED ' + error.message + '\n'); process.exitCode = 1; });
