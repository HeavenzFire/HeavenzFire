const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');

const OUT_DIR = 'C:\\Users\\rucke\\HeavenzFire\\UnifiedField\\HeavenzFire\\UnifiedField\\QuantumLab\\rd_artifacts';
const HISTORY_PATH = path.join(OUT_DIR, 'evolution-log.jsonl');
const DISPATCH_URL = 'http://127.0.0.1:8791/dispatch';
const OLLAMA_URL = 'http://127.0.0.1:11434';

function httpJson(urlStr, method = 'GET', bodyObj = null) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const payload = bodyObj ? JSON.stringify(bodyObj) : null;
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname,
        method,
        headers: payload
          ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
          : {}
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => { raw += c; });
        res.on('end', () => {
          try {
            resolve(JSON.parse(raw));
          } catch (e) {
            reject(new Error(`Bad JSON from ${urlStr}: ${raw.slice(0, 160)}`));
          }
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function getRecentHistory(limit = 5) {
  if (!fs.existsSync(HISTORY_PATH)) return [];
  return fs
    .readFileSync(HISTORY_PATH, 'utf8')
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(-limit)
    .map((line) => {
      try { return JSON.parse(line); } catch { return null; }
    })
    .filter(Boolean);
}

function extractCodeBlock(text) {
  const match = text.match(/```(?:javascript|js|cjs)?\s*([\s\S]*?)```/i);
  return (match ? match[1] : text).trim();
}

async function runEvolutionStep(stepNumber) {
  const tags = await httpJson(`${OLLAMA_URL}/api/tags`);
  const sorted = (tags.models || []).slice().sort((a, b) => (a.size || 0) - (b.size || 0));
  const model = sorted[0] && sorted[0].name;
  if (!model) throw new Error('No local Ollama model available');

  const prior = getRecentHistory(5);
  const contextSummary = prior.length === 0
    ? 'No prior experiments yet. Establish a baseline benchmark in balanced ternary logic, non-Euclidean field integration, or quantum pulse control.'
    : 'Prior verified bare-metal results:\n' +
      prior.map((p) => `- Step ${p.step} [${p.hypothesis}]: stdout=${p.execution_stdout}`).join('\n');

  // Phase 1: Formulate a genuinely new hypothesis building on prior results (no static queue)
  const hypPrompt =
    `You are an autonomous bare-metal R&D system advancing computational physics, balanced ternary kernels, and DSP.\n` +
    `${contextSummary}\n` +
    `Propose ONE new, concrete engineering experiment or algorithmic optimization that builds upon or surpasses prior runs. ` +
    `Reply with ONLY a 1-sentence technical specification.`;

  const hypRes = await httpJson(`${OLLAMA_URL}/api/chat`, 'POST', {
    model,
    messages: [{ role: 'user', content: hypPrompt }],
    stream: false,
    options: { num_ctx: 2048, num_predict: 120, temperature: 0.7 }
  });

  const hypothesis = ((hypRes.message && (hypRes.message.content || hypRes.message.thinking)) || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!hypothesis) throw new Error('Empty hypothesis generated');

  // Phase 2: Synthesize standalone executable code to test the hypothesis on CPU
  const codePrompt =
    `Write a standalone Node.js CommonJS module (zero external dependencies; only assert, crypto, perf_hooks) that implements and benchmarks this hypothesis:\n` +
    `"${hypothesis}"\n` +
    `Include strict assert() invariants and print a single JSON summary line with real measured timings/metrics to stdout. Output ONLY code inside \`\`\`javascript fences.`;

  const codeRes = await httpJson(`${OLLAMA_URL}/api/chat`, 'POST', {
    model,
    messages: [{ role: 'user', content: codePrompt }],
    stream: false,
    options: { num_ctx: 2048, num_predict: 1000, temperature: 0.25 }
  });

  const rawCode = (codeRes.message && (codeRes.message.content || codeRes.message.thinking)) || '';
  const code = extractCodeBlock(rawCode);

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const stamp = Date.now();
  const artifactFile = path.join(OUT_DIR, `rd-gen-${stepNumber}-${stamp}.cjs`);
  fs.writeFileSync(artifactFile, code, 'utf8');

  try {
    execFileSync(process.execPath, ['--check', artifactFile], { stdio: 'pipe' });
    const stdout = execFileSync(process.execPath, [artifactFile], { stdio: 'pipe', encoding: 'utf8' }).trim();
    if (!stdout) throw new Error('Experiment produced empty stdout');

    const record = {
      step: stepNumber,
      timestamp_utc: new Date().toISOString(),
      model,
      hypothesis,
      artifact: path.basename(artifactFile),
      artifact_sha256: crypto.createHash('sha256').update(code).digest('hex'),
      execution_stdout: stdout.slice(0, 800)
    };

    fs.appendFileSync(HISTORY_PATH, JSON.stringify(record) + '\n', 'utf8');

    const receiptRes = await httpJson(DISPATCH_URL, 'POST', {
      task: `Evolutionary R&D Step #${stepNumber}: ${hypothesis.slice(0, 80)}`,
      mode: 'code-audit',
      targets: [{ id: 'WORKER-RD-ARTIFACTS', dir: OUT_DIR }]
    });

    return {
      ...record,
      chain_tip: receiptRes.receipt && receiptRes.receipt.final_sealed_receipt_sha256
    };
  } catch (err) {
    if (fs.existsSync(artifactFile)) fs.unlinkSync(artifactFile);
    throw err;
  }
}

async function runForever() {
  let step = getRecentHistory(1000).length + 1;
  console.log(`HF_EVOLUTIONARY_RD_ONLINE starting at Step #${step}`);
  while (true) {
    try {
      const res = await runEvolutionStep(step);
      console.log(`[STEP ${res.step}] VERIFIED | HYPOTHESIS: ${res.hypothesis}`);
      console.log(`  METRICS: ${res.execution_stdout} | CHAIN_TIP=${res.chain_tip}`);
      step += 1;
    } catch (err) {
      console.error(`[STEP ${step}] DISCARDED (${err.message.split(/\r?\n/)[0]}) - mutating next attempt...`);
    }
  }
}

runForever();