'use strict';
const crypto = require('node:crypto');
const http = require('node:http');
const readline = require('node:readline');
const { WebSocketServer, WebSocket } = require('ws');
const { collectSnapshot } = require('./cdp-observer.cjs');
const MAX_FRAME = 65536, TIMEOUT = 15000;
const TOOLS = [
  { name: 'capture_browser_evidence', description: 'Capture a read-only loopback CDP snapshot: origins, storage quota and IndexedDB schema only; no record values or credentials.', inputSchema: { type: 'object', properties: { maxTargets: { type: 'integer', minimum: 1, maximum: 40 } }, additionalProperties: false } },
  { name: 'list_tabs', description: 'List existing HTTP(S) tabs. All domains are owner-approved; internal browser pages are excluded.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'get_metrics', description: 'Return local browser bridge counters without page content.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'read_tab', description: 'Read visible body text from an existing HTTP(S) tab; no cookies, credentials, form values, or web storage.', inputSchema: { type: 'object', properties: { tabId: { type: 'integer', minimum: 0 } }, required: ['tabId'], additionalProperties: false } },
  { name: 'navigate_tab', description: 'Navigate an existing HTTP(S) tab to an HTTP(S) URL; validate final URL and report redirects.', inputSchema: { type: 'object', properties: { tabId: { type: 'integer', minimum: 0 }, url: { type: 'string', maxLength: 4096 } }, required: ['tabId', 'url'], additionalProperties: false } }
];
function safeHexEqual(a,b) { if(typeof a!=='string'||typeof b!=='string'||! /^[a-f0-9]{64}$/i.test(a)||! /^[a-f0-9]{64}$/i.test(b)) return false; return crypto.timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex')); }
function createBridge({ token, extensionId, port=18796 }) {
  if (Buffer.byteLength(token || '') < 32) throw new Error('HF_BRIDGE_TOKEN must be 32+ bytes.');
  if (!/^[a-p]{32}$/.test(extensionId || '')) throw new Error('HF_EXTENSION_ID must be the exact unpacked extension ID.');
  const origin = 'chrome-extension://' + extensionId;
  const server = http.createServer((_req,res)=>{res.writeHead(404,{'cache-control':'no-store'});res.end();});
  const wss = new WebSocketServer({noServer:true,maxPayload:MAX_FRAME});
  const pending = new Map(); let peer = null;
  const metrics = { connections:0, rejectedOrigins:0, rejectedAuth:0, requests:0, timeouts:0 };
  server.on('upgrade',(req,socket,head)=>{
    if(req.headers.origin!==origin || req.url!=='/bridge') { metrics.rejectedOrigins++; socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');socket.destroy();return; }
    wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req));
  });
  wss.on('connection',ws=>{
    if(peer&&peer.readyState===WebSocket.OPEN)peer.close(4001,'replaced');
    peer=ws;metrics.connections++;const nonce=crypto.randomBytes(32).toString('base64url');let authed=false;
    ws.send(JSON.stringify({type:'challenge',nonce}));
    const authTimer=setTimeout(()=>{if(!authed)ws.close(4003,'auth timeout');},5000);
    ws.on('message',raw=>{
      let m;try{m=JSON.parse(raw.toString());}catch{ws.close(4002,'bad json');return;}
      if(!authed){const expected=crypto.createHmac('sha256',token).update(nonce).digest('hex');if(m.type!=='authenticate'||!safeHexEqual(m.proof,expected)){metrics.rejectedAuth++;ws.close(4003,'auth failed');return;}authed=true;clearTimeout(authTimer);ws.send(JSON.stringify({type:'ready'}));return;}
      if(m.type==='response'&&typeof m.requestId==='string'){const p=pending.get(m.requestId);if(p){clearTimeout(p.timer);pending.delete(m.requestId);p.resolve(m.result);}}
    });
    ws.on('close',()=>{clearTimeout(authTimer);if(peer===ws)peer=null;for(const [id,p] of pending){clearTimeout(p.timer);p.reject(Object.assign(new Error('Extension disconnected.'),{code:'EXTENSION_DISCONNECTED'}));pending.delete(id);}});
  });
  function request(method,args={}) {
    if(!peer||peer.readyState!==WebSocket.OPEN)return Promise.reject(Object.assign(new Error('Chrome extension offline.'),{code:'EXTENSION_OFFLINE'}));
    const id=crypto.randomUUID();metrics.requests++;
    return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(id);metrics.timeouts++;reject(Object.assign(new Error('Bridge request timed out.'),{code:'BRIDGE_TIMEOUT'}));},TIMEOUT);pending.set(id,{resolve,reject,timer});peer.send(JSON.stringify({type:'request',requestId:id,method,args}));});
  }
  return { request, metrics, listen:()=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>resolve(server.address()));}), close:()=>new Promise(resolve=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(new Error('closing'));}pending.clear();if(peer&&peer.readyState===WebSocket.OPEN)peer.close(1001,'server shutdown');wss.close(()=>server.close(()=>resolve()));}) };
}
function result(value){return{content:[{type:'text',text:JSON.stringify(value)}]};}
function error(code,message){return{content:[{type:'text',text:JSON.stringify({ok:false,error:{code,message}})}],isError:true};}
function createToolApi(bridge, snapshot=collectSnapshot) {
 return async(name,args)=>{
  if(!TOOLS.some(t=>t.name===name))return error('UNKNOWN_TOOL','Unknown tool.');
  if(!args||typeof args!=='object'||Array.isArray(args))return error('INVALID_ARGUMENTS','Arguments must be an object.');
  if((name==='list_tabs'||name==='get_metrics')&&Object.keys(args).length)return error('INVALID_ARGUMENTS',name+' accepts no arguments.');
  if(name==='capture_browser_evidence'){
   if(Object.keys(args).some(key=>key!=='maxTargets'))return error('INVALID_ARGUMENTS','capture_browser_evidence accepts only maxTargets.');
   const maxTargets=args.maxTargets===undefined?20:args.maxTargets;
   if(!Number.isInteger(maxTargets)||maxTargets<1||maxTargets>40)return error('INVALID_ARGUMENTS','maxTargets must be an integer from 1 to 40.');
   try{const records=await snapshot({endpoint:process.env.HF_CDP_ENDPOINT||'http://127.0.0.1:9222/json/version',maxTargets});return result({schema:'heavenzfire.browser-evidence.v1',record_count:records.length,records});}
   catch(e){return error(e.code||'CDP_SNAPSHOT_FAILED',e.message||'CDP snapshot failed.');}
  }
  if(name==='read_tab'&&(!Number.isInteger(args.tabId)||args.tabId<0))return error('INVALID_TAB_ID','tabId must be a non-negative integer.');
  if(name==='navigate_tab'&&(!Number.isInteger(args.tabId)||args.tabId<0||typeof args.url!=='string'||args.url.length>4096))return error('INVALID_ARGUMENTS','navigate_tab requires tabId and a URL up to 4096 characters.');
  try{const r=await bridge.request(name,args);return r&&r.ok?result(r.data):error(r?.error?.code||'BRIDGE_FAILURE',r?.error?.message||'Browser operation failed.');}
  catch(e){return error(e.code||'BRIDGE_FAILURE',e.message||'Browser operation failed.');}
 };
}
async function handleRpcMessage(api, message) {
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string' || message.method.startsWith('notifications/')) return null;
  let response, failure;
  try {
    if (message.method === 'initialize') {
      response = { protocolVersion: '2024-11-05', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'heavenzfire-browser-bridge', version: '1.1.0' } };
    } else if (message.method === 'ping') {
      response = {};
    } else if (message.method === 'tools/list') {
      response = { tools: TOOLS };
    } else if (message.method === 'tools/call') {
      if (typeof message.params?.name !== 'string') throw Object.assign(new Error('Tool name required.'), { code: -32602 });
      response = await api(message.params.name, message.params.arguments || {});
    } else {
      throw Object.assign(new Error('Method not found.'), { code: -32601 });
    }
  } catch (error) {
    failure = { code: error.code || -32603, message: String(error.message || error) };
  }
  if (message.id === undefined) return null;
  return failure ? { jsonrpc: '2.0', id: message.id, error: failure } : { jsonrpc: '2.0', id: message.id, result: response };
}
function startStdio(api) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async line => {
    if (Buffer.byteLength(line) > MAX_FRAME) return;
    let message;
    try { message = JSON.parse(line); } catch { return; }
    const response = await handleRpcMessage(api, message);
    if (response) process.stdout.write(JSON.stringify(response) + '\n');
  });
}

async function main(){
 const bridge=createBridge({
  token:process.env.HF_BRIDGE_TOKEN||'',
  extensionId:process.env.HF_EXTENSION_ID||'',
  port:Number(process.env.HF_BRIDGE_PORT||18796)
 });
 const address=await bridge.listen();
 process.stderr.write('Browser bridge on '+address.address+':'+address.port+' (loopback only)\\n');
 startStdio(createToolApi(bridge));
}

if(require.main===module)main().catch(e=>{process.stderr.write(String(e.stack||e)+'\n');process.exitCode=1;});
module.exports={createBridge,createToolApi,handleRpcMessage,TOOLS};
