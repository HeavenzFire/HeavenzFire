const { execFileSync, fork } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');

const REPORT_DIR = 'C:\\Users\\rucke\\HeavenzFire\\UnifiedField\\HeavenzFire\\UnifiedField\\QuantumLab\\reports';
const LEDGER_PATH = path.join(REPORT_DIR, 'swarm-chain-ledger.jsonl');
const HOST = '127.0.0.1';
const PORT = 8791;

function getLastChainHash() {
  if (!fs.existsSync(LEDGER_PATH)) return '0'.repeat(64);
  const lines = fs.readFileSync(LEDGER_PATH, 'utf8').split(/\r?\n/).filter(line => line.trim());
  let expectedPrevious = '0'.repeat(64);
  for (let index = 0; index < lines.length; index++) {
    let entry;
    try {
      entry = JSON.parse(lines[index]);
    } catch {
      throw new Error('Receipt ledger contains invalid JSON at line ' + (index + 1) + '; refusing to extend chain');
    }
    if (!entry || entry.prev_receipt_sha256 !== expectedPrevious ||
        !/^[a-f0-9]{64}$/i.test(entry.final_sealed_receipt_sha256 || '')) {
      throw new Error('Receipt ledger chain validation failed at line ' + (index + 1) + '; refusing to extend chain');
    }
    expectedPrevious = entry.final_sealed_receipt_sha256;
  }
  return expectedPrevious;
}

function hasValidDispatchToken(req) {
  const expected = process.env.HEAVENZFIRE_SWARM_DISPATCH_TOKEN || '';
  const authorization = req.headers.authorization || '';
  if (!expected || !authorization.startsWith('Bearer ')) return false;
  const supplied = Buffer.from(authorization.slice(7));
  const configured = Buffer.from(expected);
  return supplied.length === configured.length && crypto.timingSafeEqual(supplied, configured);
}

function queryLocalModel(promptText) {
  const model = 'heavenzfire-qwen-0.5b';
  const payload = JSON.stringify({
    model,
    messages: [{ role: 'user', content: promptText }],
    temperature: 0.1,
    max_tokens: 120,
    stream: false
  });
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port: 11801,
      path: '/v1/chat/completions',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, (res) => {
      let raw = '';
      res.on('data', chunk => { raw += chunk; });
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error('Local llama-server HTTP ' + res.statusCode + ': ' + raw.slice(0, 400)));
          return;
        }
        try {
          const parsed = JSON.parse(raw);
          const content = parsed && parsed.choices && parsed.choices[0] &&
            parsed.choices[0].message && parsed.choices[0].message.content;
          if (typeof content !== 'string' || !content.trim()) {
            throw new Error('Missing chat completion message content');
          }
          resolve({ model: parsed.model || model, response: content.replace(/\s+/g, ' ').trim() });
        } catch (err) {
          reject(new Error('Invalid local chat-completions response: ' + err.message));
        }
      });
    });
    req.on('error', reject);
    req.end(payload);
  });
}

if (process.argv[2] === '--worker') {
  const [, , , mode, workerId, targetArg] = process.argv;
  const start = Date.now();

  if (mode === 'fs-audit' || mode === 'code-audit') {
    const files = [];
    const syntaxFailures = [];

    function walk(dir) {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === '.git' || entry.name.endsWith('.bak')) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.isFile() && /\.(cjs|js|ts|py|json|ps1)$/i.test(entry.name)) {
          const buf = fs.readFileSync(full);
          const rel = path.relative(targetArg, full);
          let syntaxOk = true;

          if (mode === 'code-audit') {
            try {
              if (/\.(cjs|js)$/i.test(entry.name)) {
                execFileSync(process.execPath, ['--check', full], { stdio: 'pipe' });
              } else if (/\.py$/i.test(entry.name)) {
                execFileSync('python', ['-m', 'py_compile', full], { stdio: 'pipe' });
              } else if (/\.ps1$/i.test(entry.name)) {
                const psCmd = `$e=$null;[void][System.Management.Automation.Language.Parser]::ParseFile('${full.replace(/'/g, "''")}',[ref]$null,[ref]$e);if($e.Count -gt 0){throw $e[0].Message}`;
                execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psCmd], { stdio: 'pipe' });
              }
            } catch (err) {
              syntaxOk = false;
              const syntaxError = (err.stderr ? err.stderr.toString() : err.message).split(/\r?\n/)[0];
              syntaxFailures.push({ file: rel, error: syntaxError });
            }
          }

          files.push({
            file: rel,
            bytes: buf.length,
            sha256: crypto.createHash('sha256').update(buf).digest('hex'),
            syntax_ok: syntaxOk
          });
        }
      }
    }

    walk(targetArg);
    const manifestHash = crypto.createHash('sha256').update(JSON.stringify(files)).digest('hex');

    process.send({
      worker_id: workerId,
      mode,
      pid: process.pid,
      target_dir: targetArg,
      duration_ms: Date.now() - start,
      file_count: files.length,
      total_bytes: files.reduce((sum, f) => sum + f.bytes, 0),
      syntax_failures_count: syntaxFailures.length,
      syntax_failures: syntaxFailures.slice(0, 10),
      manifest_sha256: manifestHash
    });
    process.exit(0);
  }

  if (mode === 'ollama-signer') {
    process.on('message', async (msg) => {
      if (!msg || !msg.consolidated_sha256) return;
      try {
        const failureNote = msg.total_failures > 0
          ? `Detected ${msg.total_failures} syntax failures across JS/Python/PowerShell: ${JSON.stringify(msg.sample_failures)}.`
          : 'Zero syntax errors detected across all scanned JS, Python, and PowerShell files.';

        const prompt =
          `Engineering audit for task "${msg.task_name}". Scanned ${msg.total_files} files (${msg.total_bytes} bytes). ` +
          `${failureNote} Provide a 2-sentence engineering status assessment without inventing hashes.`;

        const ollamaOut = await queryLocalModel(prompt);
        const signatureHash = crypto
          .createHash('sha256')
          .update(`${msg.run_id}:${msg.prev_chain_hash}:${msg.consolidated_sha256}:${ollamaOut.model}:${ollamaOut.response}`)
          .digest('hex');

        process.send({
          worker_id: workerId,
          mode,
          pid: process.pid,
          endpoint: 'http://127.0.0.1:11801/v1/chat/completions',
          model: ollamaOut.model,
          duration_ms: Date.now() - start,
          attested_manifest_sha256: msg.consolidated_sha256,
          summary: ollamaOut.response,
          signed_summary_sha256: signatureHash
        });
        process.exit(0);
      } catch (err) {
        process.send({
          worker_id: workerId,
          mode,
          pid: process.pid,
          endpoint: 'http://127.0.0.1:11801/v1/chat/completions',
          duration_ms: Date.now() - start,
          error: err.message
        });
        process.exit(0);
      }
    });
  }
} else {
  function executeSwarmRun(taskPayload = {}) {
    const runId = `HF-SWARM-FIELD-${Date.now()}`;
    const taskName = taskPayload.task || 'Default Multi-Language Code & Integrity Sweep';
    const prevChainHash = getLastChainHash();
    if (taskPayload.mode === 'browser-task') {
      const browserWorker = path.join(__dirname, 'browser-agent-worker.cjs');
      const b64Job = Buffer.from(JSON.stringify(taskPayload)).toString('base64');
      return new Promise((resolve, reject) => {
        const child = fork(browserWorker, [b64Job], { stdio: 'inherit' });
        let workerOut = null;
        child.on('message', (msg) => { workerOut = msg; });
        child.on('exit', (code) => {
          if (code !== 0 || !workerOut || workerOut.error) {
            return reject(new Error((workerOut && workerOut.error) || `browser-agent-worker exited ${code}`));
          }
          const finalSealHash = crypto
            .createHash('sha256')
            .update(JSON.stringify({ prevChainHash, workerOut }))
            .digest('hex');

          const receipt = {
            run_id: runId,
            task: taskName,
            mode: 'browser-task',
            timestamp_utc: new Date().toISOString(),
            coordinator_pid: process.pid,
            prev_receipt_sha256: prevChainHash,
            final_sealed_receipt_sha256: finalSealHash,
            workers: [workerOut]
          };

          fs.mkdirSync(REPORT_DIR, { recursive: true });
          const receiptPath = path.join(REPORT_DIR, `${runId}.json`);
          fs.writeFileSync(receiptPath, JSON.stringify(receipt, null, 2), 'utf8');
          fs.appendFileSync(
            LEDGER_PATH,
            JSON.stringify({
              run_id: runId,
              timestamp_utc: receipt.timestamp_utc,
              prev_receipt_sha256: prevChainHash,
              final_sealed_receipt_sha256: finalSealHash,
              receipt_file: path.basename(receiptPath)
            }) + '\n',
            'utf8'
          );
          resolve({ receiptPath, ledgerPath: LEDGER_PATH, receipt });
        });
      });
    }
    if (taskPayload.mode === 'browser-task') {
      const browserWorker = path.join(__dirname, 'browser-agent-worker.cjs');
      const b64Job = Buffer.from(JSON.stringify(taskPayload)).toString('base64');
      return new Promise((resolve, reject) => {
        const child = fork(browserWorker, [b64Job], { stdio: 'inherit' });
        let workerOut = null;
        child.on('message', (msg) => { workerOut = msg; });
        child.on('exit', (code) => {
          if (code !== 0 || !workerOut || workerOut.error) {
            return reject(new Error((workerOut && workerOut.error) || `browser-agent-worker exited ${code}`));
          }
          const finalSealHash = crypto
            .createHash('sha256')
            .update(JSON.stringify({ prevChainHash, workerOut }))
            .digest('hex');

          const receipt = {
            run_id: runId,
            task: taskName,
            mode: 'browser-task',
            timestamp_utc: new Date().toISOString(),
            coordinator_pid: process.pid,
            prev_receipt_sha256: prevChainHash,
            final_sealed_receipt_sha256: finalSealHash,
            workers: [workerOut]
          };

          fs.mkdirSync(REPORT_DIR, { recursive: true });
          const receiptPath = path.join(REPORT_DIR, `${runId}.json`);
          fs.writeFileSync(receiptPath, JSON.stringify(receipt, null, 2), 'utf8');
          fs.appendFileSync(
            LEDGER_PATH,
            JSON.stringify({
              run_id: runId,
              timestamp_utc: receipt.timestamp_utc,
              prev_receipt_sha256: prevChainHash,
              final_sealed_receipt_sha256: finalSealHash,
              receipt_file: path.basename(receiptPath)
            }) + '\n',
            'utf8'
          );
          resolve({ receiptPath, ledgerPath: LEDGER_PATH, receipt });
        });
      });
    }
    const workerMode = taskPayload.mode === 'fs-audit' ? 'fs-audit' : 'code-audit';

    const fsTargets = Array.isArray(taskPayload.targets) && taskPayload.targets.length > 0
      ? taskPayload.targets
      : [
          { id: 'WORKER-QUANTUMLAB', dir: 'C:\\Users\\rucke\\HeavenzFire\\UnifiedField\\HeavenzFire\\UnifiedField\\QuantumLab' }
        ];

    const signerChild = fork(__filename, ['--worker', 'ollama-signer', 'WORKER-OLLAMA-SIGNER', '127.0.0.1:11801'], {
      stdio: 'inherit'
    });

    const signerResultPromise = new Promise((resolve, reject) => {
      let signerResult = null;
      signerChild.on('message', (msg) => { signerResult = msg; });
      signerChild.on('exit', (code) => {
        if (code === 0 && signerResult) resolve(signerResult);
        else reject(new Error(`WORKER-OLLAMA-SIGNER exited with code ${code}`));
      });
    });

    const fsResultsPromise = Promise.all(
      fsTargets.map(
        (t) =>
          new Promise((resolve, reject) => {
            const child = fork(__filename, ['--worker', workerMode, t.id, t.dir], { stdio: 'inherit' });
            let result = null;
            child.on('message', (msg) => { result = msg; });
            child.on('exit', (code) => {
              if (code === 0 && result) resolve(result);
              else reject(new Error(`${t.id} exited with code ${code}`));
            });
          })
      )
    ).then((fsResults) => {
      const consolidatedHash = crypto
        .createHash('sha256')
        .update(JSON.stringify(fsResults))
        .digest('hex');

      const totalFiles = fsResults.reduce((sum, w) => sum + w.file_count, 0);
      const totalBytes = fsResults.reduce((sum, w) => sum + w.total_bytes, 0);
      const allFailures = fsResults.flatMap((w) => w.syntax_failures || []);

      signerChild.send({
        run_id: runId,
        task_name: taskName,
        prev_chain_hash: prevChainHash,
        consolidated_sha256: consolidatedHash,
        total_files: totalFiles,
        total_bytes: totalBytes,
        total_failures: allFailures.length,
        sample_failures: allFailures.slice(0, 3)
      });

      return { fsResults, consolidatedHash };
    });

    return Promise.all([fsResultsPromise, signerResultPromise]).then(([{ fsResults, consolidatedHash }, signerData]) => {
      const allWorkers = [...fsResults, signerData];
      const finalSealHash = crypto
        .createHash('sha256')
        .update(JSON.stringify({ prevChainHash, allWorkers }))
        .digest('hex');

      const receipt = {
        run_id: runId,
        task: taskName,
        mode: workerMode,
        timestamp_utc: new Date().toISOString(),
        coordinator_pid: process.pid,
        prev_receipt_sha256: prevChainHash,
        consolidated_manifest_sha256: consolidatedHash,
        final_sealed_receipt_sha256: finalSealHash,
        workers: allWorkers
      };

      fs.mkdirSync(REPORT_DIR, { recursive: true });
      const receiptPath = path.join(REPORT_DIR, `${runId}.json`);
      fs.writeFileSync(receiptPath, JSON.stringify(receipt, null, 2), 'utf8');

      fs.appendFileSync(
        LEDGER_PATH,
        JSON.stringify({
          run_id: runId,
          timestamp_utc: receipt.timestamp_utc,
          prev_receipt_sha256: prevChainHash,
          final_sealed_receipt_sha256: finalSealHash,
          receipt_file: path.basename(receiptPath)
        }) + '\n',
        'utf8'
      );

      return { receiptPath, ledgerPath: LEDGER_PATH, receipt };
    });
  }

  if (process.argv[2] === '--serve') {
    const server = http.createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'GET' && req.url === '/health') {
        res.writeHead(200);
        res.end(JSON.stringify({ status: 'ONLINE', pid: process.pid, port: PORT, chain_tip: getLastChainHash() }));
        return;
      }
      if (req.method === 'POST' && req.url === '/dispatch') {
        if (!hasValidDispatchToken(req)) {
          res.writeHead(401);
          res.end(JSON.stringify({ ok: false, error: 'Bearer dispatch token required' }));
          return;
        }
        let body = '';
        req.on('data', (chunk) => { body += chunk; });
        req.on('end', async () => {
          try {
            const payload = body ? JSON.parse(body) : {};
            const out = await executeSwarmRun(payload);
            res.writeHead(200);
            res.end(JSON.stringify({ ok: true, receipt_path: out.receiptPath, ledger_path: out.ledgerPath, receipt: out.receipt }, null, 2));
          } catch (err) {
            res.writeHead(500);
            res.end(JSON.stringify({ ok: false, error: err.message }));
          }
        });
        return;
      }
      res.writeHead(404);
      res.end(JSON.stringify({ error: 'Use GET /health or POST /dispatch' }));
    });

    server.timeout = 0;
    server.requestTimeout = 0;
    server.headersTimeout = 0;
    server.keepAliveTimeout = 0;
    server.listen(PORT, HOST, () => {
      console.log(`HF_SWARM_DISPATCHER_ONLINE http://${HOST}:${PORT} (PID ${process.pid})`);
    });
  } else {
    executeSwarmRun()
      .then(({ receiptPath, receipt }) => {
        console.log(`RECEIPT: ${receiptPath}`);
        console.log(`FINAL SEAL SHA-256: ${receipt.final_sealed_receipt_sha256}`);
      })
      .catch((err) => {
        console.error('SWARM_EXECUTION_FAILED:', err.message);
        process.exit(1);
      });
  }
}