'use strict';
const http = require('node:http');
const crypto = require('node:crypto');

const HOST = '127.0.0.1';
const PORT = Number(process.env.HF_PA_BRIDGE_PORT || 18798);
const INBOX = process.env.HF_PA_INBOX_URL || 'http://127.0.0.1:18796/api/tasks';
const TOKEN = process.env.HF_PA_BRIDGE_TOKEN || '';

function safeEqual(a, b) {
  const aa = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
function send(res, status, body) {
  res.writeHead(status, {'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
  res.end(JSON.stringify(body));
}
async function readBody(req) {
  const chunks=[]; let size=0;
  for await (const c of req) { size += c.length; if (size > 8192) throw Object.assign(new Error('body_too_large'),{status:413}); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw Object.assign(new Error('invalid_json'),{status:400}); }
}
function createServer({token=TOKEN, inboxUrl=INBOX, fetchImpl=fetch}={}) {
  return http.createServer(async (req,res) => {
    try {
      const url = new URL(req.url,'http://127.0.0.1');
      if (req.method==='GET' && url.pathname==='/health') return send(res,200,{ok:true,service:'heavenzfire-power-automate-adapter',host:HOST,mode:'proposal-only',approvalRequired:true});
      if (req.method!=='POST' || url.pathname!=='/v1/proposals') return send(res,404,{ok:false,error:'not_found'});
      if (!token || !safeEqual((req.headers.authorization||'').replace(/^Bearer\s+/i,''),token)) return send(res,401,{ok:false,error:'unauthorized'});
      if (!String(req.headers['content-type']||'').toLowerCase().startsWith('application/json')) return send(res,415,{ok:false,error:'application_json_required'});
      const body=await readBody(req);
      const goal=typeof body.goal==='string'?body.goal.trim():'';
      const taskId=typeof body.taskId==='string'?body.taskId.trim():crypto.randomUUID();
      if (!goal || goal.length>4000) return send(res,400,{ok:false,error:'goal_must_be_1_to_4000_characters'});
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(taskId)) return send(res,400,{ok:false,error:'invalid_task_id'});
      const now=new Date().toISOString();
      const taskRecord={schema:'heavenzfire.shared-task.v1',taskId,source:'power-automate-cloud',goal,status:'proposed',approvalState:'pending',evidence:[],createdAt:now,updatedAt:now,metadata:{origin:'power-automate-cloud',executionAllowed:false}};
      const upstream=await fetchImpl(inboxUrl,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({taskRecord}),signal:AbortSignal.timeout(5000)});
      const data=await upstream.json().catch(()=>({}));
      if (!upstream.ok || data.ok!==true) return send(res,502,{ok:false,error:'local_inbox_rejected_proposal',upstreamStatus:upstream.status,detail:data.error||null});
      return send(res,upstream.status===201?201:200,{ok:true,taskId,status:'proposed',approvalState:'pending',executionStarted:false,approvalRequired:true,duplicate:!!data.duplicate});
    } catch(e) { return send(res,e.status||502,{ok:false,error:e.message||'adapter_error'}); }
  });
}
if (require.main===module) {
  if (!Number.isInteger(PORT)||PORT<1024||PORT>65535) throw new Error('HF_PA_BRIDGE_PORT must be 1024..65535');
  if (!TOKEN || TOKEN.length<32) throw new Error('Set HF_PA_BRIDGE_TOKEN to a random secret of at least 32 characters.');
  const server=createServer();
  server.listen(PORT,HOST,()=>process.stdout.write('HF_POWER_AUTOMATE_ADAPTER_READY '+HOST+':'+PORT+' proposal-only\n'));
}
module.exports={createServer,safeEqual};
