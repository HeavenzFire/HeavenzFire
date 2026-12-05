'use strict';
const http = require('node:http');
const path = require('node:path');
const {appendEvent, verifyLedger} = require('./evidence-ledger.cjs');
const {deescalationPlan, continuityHandoff} = require('./resilience-core.cjs');

const HOST = '127.0.0.1';
const PORT = Number(process.env.HF_RESILIENCE_PORT || 18840);
const LEDGER = path.join(__dirname, 'data', 'events.jsonl');
const MAX_BODY = 16 * 1024;

function send(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {'content-type':'application/json; charset=utf-8','content-length':Buffer.byteLength(payload),'cache-control':'no-store','x-content-type-options':'nosniff'});
  res.end(payload);
}
function readJson(req) {
  return new Promise((resolve,reject)=>{
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (Buffer.byteLength(body) > MAX_BODY) { reject(new Error('body_too_large')); req.destroy(); }
    });
    req.on('end',()=>{ try { resolve(JSON.parse(body || '{}')); } catch { reject(new Error('invalid_json')); } });
    req.on('error',reject);
  });
}
const server = http.createServer(async (req,res)=>{
  const host = String(req.headers.host || '');
  if (!(host === `127.0.0.1:${PORT}` || host === `localhost:${PORT}`)) return send(res,403,{error:'loopback_host_only'});
  if (req.method === 'GET' && req.url === '/health') {
    const ledger = verifyLedger(LEDGER);
    return send(res,ledger.valid?200:503,{service:'public-interest-resilience',status:ledger.valid?'ready':'degraded',binding:HOST,port:PORT,ledgerValid:ledger.valid,ledgerEntries:ledger.entries,externalIngestion:false,autonomousActions:false});
  }
  if (req.method === 'GET' && req.url === '/api/deescalation') return send(res,200,deescalationPlan());
  if (req.method === 'GET' && req.url === '/api/continuity') return send(res,200,continuityHandoff({currentStatus:'local_prototype_running',declaredCapabilities:['validated event intake','hash-chained local evidence ledger','de-escalation checklist','continuity handoff'],openRisks:['No external source adapters','No translation engine','No graph analytics','No independent backup configured'],nextActions:['Configure approved public dataset adapters','Add reviewed multilingual translation','Implement temporal and topology analytics','Run backup and restore drill']}));
  if (req.method === 'GET' && req.url === '/api/ledger/status') return send(res,200,verifyLedger(LEDGER));
  if (req.method === 'POST' && req.url === '/api/events') {
    try { const event = await readJson(req); const result = appendEvent(LEDGER,event); return send(res,201,{accepted:true,...result}); }
    catch (error) { return send(res,400,{accepted:false,error:String(error.message || 'invalid_request').slice(0,160)}); }
  }
  return send(res,404,{error:'not_found'});
});
server.listen(PORT,HOST,()=>process.stdout.write(JSON.stringify({event:'listening',host:HOST,port:PORT,ledger:LEDGER})+'\n'));
server.on('error',error=>{process.stderr.write(String(error.stack || error)+'\n');process.exitCode=1;});
process.on('SIGINT',()=>server.close(()=>process.exit(0)));
process.on('SIGTERM',()=>server.close(()=>process.exit(0)));
