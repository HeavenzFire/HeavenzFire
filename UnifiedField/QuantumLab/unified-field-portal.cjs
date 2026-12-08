'use strict';
const http = require('node:http');
const HOST = '127.0.0.1';
const PORT = Number(process.env.UF_PORT || 3002);
const TARGETS = [
  { name: 'Elysium Gateway UI', url: 'http://127.0.0.1:3000/', kind: 'http' },
  { name: 'Pantheon Neural UI', url: 'http://127.0.0.1:3001/', kind: 'http' },
  { name: 'Pantheon Unified Health', url: 'http://127.0.0.1:3001/api/unified-field/health', kind: 'json' },
  { name: 'Local Inference Gateway', url: 'http://127.0.0.1:11800/health', kind: 'json' },
  { name: '16-Role Coordinator', url: 'http://127.0.0.1:18797/health', kind: 'json' }
];
const page = [
"<!doctype html>",
"<html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><meta name='theme-color' content='#080b14'><title>HeavenzFire Unified Field</title>",
"<style>*{box-sizing:border-box}body{margin:0;background:#080b14;color:#e8edf8;font:14px/1.5 system-ui,Segoe UI,sans-serif}header{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 20px;border-bottom:1px solid #263149;background:#0d1322}h1{font-size:16px;margin:0;letter-spacing:.08em}small{color:#94a3b8}.nav{display:flex;gap:8px;flex-wrap:wrap}button,a{border:1px solid #33415f;background:#131d31;color:#dbeafe;padding:9px 13px;border-radius:8px;text-decoration:none;cursor:pointer}button.active{border-color:#60a5fa;background:#1d3559}.layout{display:grid;grid-template-columns:260px 1fr;min-height:calc(100vh - 62px)}aside{padding:16px;border-right:1px solid #263149;background:#0b1120}.status{display:flex;justify-content:space-between;gap:8px;padding:10px 0;border-bottom:1px solid #202b40}.dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#64748b;margin-right:7px}.ok .dot{background:#34d399}.bad .dot{background:#f87171}main{min-width:0;padding:12px}.frame-wrap{height:calc(100vh - 90px);min-height:520px;border:1px solid #263149;border-radius:10px;overflow:hidden;background:#030712}iframe{width:100%;height:100%;border:0;background:#030712}.hint{color:#94a3b8;font-size:12px;margin:12px 0}@media(max-width:760px){.layout{grid-template-columns:1fr}aside{border-right:0;border-bottom:1px solid #263149}.frame-wrap{height:75vh}.status{display:inline-flex;width:48%;vertical-align:top}}</style></head>",
"<body><header><div><h1>HEAVENZFIRE · UNIFIED FIELD</h1><small>Local-first application workspace</small></div><div class='nav'><button id='elysium' class='active'>Elysium</button><button id='pantheon'>Pantheon</button><a href='http://127.0.0.1:3000/' target='_blank' rel='noreferrer'>Open Elysium ↗</a><a href='http://127.0.0.1:3001/' target='_blank' rel='noreferrer'>Open Pantheon ↗</a></div></header>",
"<div class='layout'><aside><h2 style='font-size:13px;margin:0 0 10px'>LIVE SERVICE STATUS</h2><div id='services'>Checking local services…</div><p class='hint'>The applications remain independently served. This portal unifies their entry point without replacing existing processes or changing their data stores.</p><button id='refresh'>Refresh status</button></aside><main><div class='frame-wrap'><iframe id='appFrame' title='Unified Field application' src='http://127.0.0.1:3000/' allow='clipboard-read; clipboard-write'></iframe></div></main></div>",
"<script>const frame=document.getElementById('appFrame');function showApp(which){frame.src=which==='pantheon'?'http://127.0.0.1:3001/':'http://127.0.0.1:3000/';document.getElementById('elysium').classList.toggle('active',which==='elysium');document.getElementById('pantheon').classList.toggle('active',which==='pantheon')}document.getElementById('elysium').addEventListener('click',()=>showApp('elysium'));document.getElementById('pantheon').addEventListener('click',()=>showApp('pantheon'));async function refreshHealth(){const el=document.getElementById('services');try{const r=await fetch('/api/health',{cache:'no-store'});const data=await r.json();el.innerHTML=data.checks.map(x=>'<div class=status '+(x.ok?'ok':'bad')+'><span><i class=dot></i>'+x.name+'</span><small>'+(x.ok?'ONLINE':'OFFLINE')+'</small></div>').join('')}catch(e){el.textContent='Portal health check failed: '+e.message}}document.getElementById('refresh').addEventListener('click',refreshHealth);refreshHealth();setInterval(refreshHealth,8000);</script></body></html>"
].join('\n');
async function probe(target) {
  try {
    const response = await fetch(target.url, { signal: AbortSignal.timeout(2500) });
    const detail = target.kind === 'json' ? await response.json().catch(() => null) : null;
    return { name: target.name, ok: response.ok, status: response.status, detail };
  } catch (error) {
    return { name: target.name, ok: false, error: String(error && error.message || error) };
  }
}
const server = http.createServer(async (req, res) => {
  if (req.url === '/api/health') {
    const checks = await Promise.all(TARGETS.map(probe));
    const body = JSON.stringify({ ok: checks.every(item => item.ok), at: new Date().toISOString(), checks });
    res.writeHead(checks.every(item => item.ok) ? 200 : 503, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(body); return;
  }
  if (req.url === '/' || req.url === '/index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(page); return;
  }
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Not found');
});
server.listen(PORT, HOST, () => process.stdout.write('HeavenzFire Unified Field portal listening at http://' + HOST + ':' + PORT + '\n'));
