'use strict';
const http = require('node:http');
const { AzraelEmulator } = require('./engine.cjs');
const HOST = '127.0.0.1', PORT = Number(process.env.AZRAEL_PORT || 18841), MAX_BODY = 4096;
const emulator = new AzraelEmulator();
function send(res,status,value) {
  const body=JSON.stringify(value);
  res.writeHead(status,{'content-type':'application/json; charset=utf-8','content-length':Buffer.byteLength(body),'cache-control':'no-store','x-content-type-options':'nosniff'});
  res.end(body);
}
async function readJson(req) {
  let raw='';
  for await (const chunk of req) { raw += chunk; if (Buffer.byteLength(raw)>MAX_BODY) throw Object.assign(new Error('Request body too large'),{status:413}); }
  try { return JSON.parse(raw || '{}'); } catch { throw Object.assign(new Error('Invalid JSON'),{status:400}); }
}
const server=http.createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,'http://127.0.0.1');
    if(req.method==='GET' && url.pathname==='/health') return send(res,200,{ok:true,service:'azrael-symbolic-emulator',mode:'simulation-only',bind:HOST,port:PORT,entities:emulator.list().length});
    if(req.method==='GET' && url.pathname==='/api/entities') return send(res,200,{entities:emulator.list()});
    const match=url.pathname.match(/^\/api\/entities\/([a-z0-9-]+)$/);
    if(req.method==='GET' && match) { try{return send(res,200,emulator.inspect(match[1]));}catch(e){return send(res,404,{error:e.message});} }
    if(req.method==='POST' && url.pathname==='/api/command') {
      const input=await readJson(req);
      try{return send(res,200,{result:emulator.command(input)});}catch(e){return send(res,400,{error:e.message});}
    }
    return send(res,404,{error:'Not found'});
  } catch(e) { return send(res,e.status || 500,{error:e.message || 'Internal error'}); }
});
if(require.main===module) server.listen(PORT,HOST,()=>process.stdout.write('AZRAEL emulator listening at http://'+HOST+':'+PORT+'\n'));
module.exports={server,emulator,HOST,PORT};
