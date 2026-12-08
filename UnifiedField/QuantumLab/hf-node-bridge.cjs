const http = require('http');
const { execSync } = require('child_process');

const PORT = 8793;
const DISPATCHER_URL = 'http://127.0.0.1:8791/dispatch';

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ONLINE', pid: process.pid, port: PORT, upstream: DISPATCHER_URL }));
    return;
  }

  let body = '';
  req.on('data', chunk => { body += chunk; });
  req.on('end', async () => {
    try {
      const payload = body ? JSON.parse(body) : {};

      if (req.method === 'POST' && req.url === '/exec') {
        const start = Date.now();
        let stdout = '';
        try {
          stdout = execSync(payload.command, { encoding: 'utf8', shell: 'powershell.exe' }).trim();
        } catch (e) {
          stdout = e.stdout ? e.stdout.toString().trim() : e.message;
        }
        const duration_ms = Date.now() - start;

        const taskName = payload.task || `PS Bare-Metal Exec: ${(payload.command || '').substring(0, 60)}`;
        const sealReq = JSON.stringify({ task: taskName, mode: 'code-audit' });

        const sealData = await new Promise((resolve, reject) => {
          const u = new URL(DISPATCHER_URL);
          const proxyReq = http.request({
            hostname: u.hostname,
            port: u.port,
            path: u.pathname,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
          }, proxyRes => {
            let data = '';
            proxyRes.on('data', chunk => { data += chunk; });
            proxyRes.on('end', () => { resolve(JSON.parse(data)); });
          });
          proxyReq.on('error', reject);
          proxyReq.write(sealReq);
          proxyReq.end();
        });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          ok: true,
          duration_ms,
          stdout,
          chain_tip: sealData.receipt.final_sealed_receipt_sha256
        }));
        return;
      }

      if (req.method === 'POST' && req.url === '/forward') {
        const upstreamData = await new Promise((resolve, reject) => {
          const u = new URL(DISPATCHER_URL);
          const proxyReq = http.request({
            hostname: u.hostname,
            port: u.port,
            path: u.pathname,
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
          }, proxyRes => {
            let data = '';
            proxyRes.on('data', chunk => { data += chunk; });
            proxyRes.on('end', () => { resolve(JSON.parse(data)); });
          });
          proxyReq.on('error', reject);
          proxyReq.write(body);
          proxyReq.end();
        });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(upstreamData));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Use GET /health, POST /exec, or POST /forward' }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err.message }));
    }
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`HF_NODE_BRIDGE_ONLINE http://127.0.0.1:${PORT} (PID ${process.pid})`);
});