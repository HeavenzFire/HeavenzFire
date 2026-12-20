'use strict';
const http=require('node:http');
const {createAvatarBody}=require('./avatar-body.cjs');
const {createSensoryEngine}=require('../SensoryEngine/sensory-engine.cjs');
const HOST='127.0.0.1',PORT=Number(process.env.HEAVENZFIRE_AVATAR_BODY_PORT||8799),body=createAvatarBody(),sensory=createSensoryEngine();
const ORIGINS=new Set(['http://127.0.0.1:8797','http://localhost:8797','http://127.0.0.1:8800','http://localhost:8800','http://127.0.0.1:8799','http://localhost:8799']);
function send(res,status,value){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"});res.end(JSON.stringify(value));}
async function readJson(req,max=16384){let raw='';for await(const chunk of req){raw+=chunk.toString('utf8');if(Buffer.byteLength(raw,'utf8')>max){const e=new Error('request_body_too_large');e.statusCode=413;throw e;}}try{return JSON.parse(raw||'{}');}catch{const e=new Error('invalid_json');e.statusCode=400;throw e;}}
const server=http.createServer(async(req,res)=>{
 const host=String(req.headers.host||'').toLowerCase();
 if(!/^(127\.0\.0\.1|localhost)(?::[0-9]{1,5})?$/.test(host))return send(res,403,{ok:false,error:'loopback_host_required'});
 const origin=req.headers.origin;
 if(origin&&!ORIGINS.has(origin))return send(res,403,{ok:false,error:'origin_not_allowed'});
 if(origin){res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');}
 if(req.method==='OPTIONS'){res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type');res.setHeader('Access-Control-Max-Age','600');res.writeHead(204);return res.end();}
 const url=new URL(req.url,'http://'+HOST+':'+PORT),p=url.pathname;
 if(req.method==='GET'&&p==='/health')return send(res,200,{ok:true,service:'heavenzfire-avatar-body',mode:'simulated',sensoryMode:'emulation',host:HOST,port:PORT,physicalActuationEnabled:false,actionPolicy:'explicit_user_confirmation_required'});
 if(req.method==='GET'&&p==='/api/state')return send(res,200,{ok:true,state:body.getState(),sensory:sensory.getState()});
 if(req.method==='GET'&&p==='/api/sensory/state')return send(res,200,{ok:true,state:sensory.getState()});
 if(req.method==='GET'&&p==='/api/sensory/events'){const n=url.searchParams.get('after')||'0';const cursor=Number(n);return send(res,200,{ok:true,events:sensory.getEvents(Number.isSafeInteger(cursor)&&cursor>=0?cursor:0)});}
 if(req.method==='GET'&&p==='/api/sensory/observations'){const n=url.searchParams.get('limit')||'20';const limit=Number(n);return send(res,200,{ok:true,observations:sensory.getObservations(Number.isSafeInteger(limit)&&limit>=0?limit:20)});}
 if(req.method==='GET'&&p==='/api/events'){const n=url.searchParams.get('after')||'0';const cursor=Number(n);return send(res,200,{ok:true,events:body.getEvents(Number.isSafeInteger(cursor)&&cursor>=0?cursor:0)});}
 if(req.method==='GET'&&p==='/api/observations'){const n=url.searchParams.get('limit')||'20';const limit=Number(n);return send(res,200,{ok:true,observations:body.getObservations(Number.isSafeInteger(limit)&&limit>=0?limit:20)});}
 if(req.method!=='POST')return send(res,405,{ok:false,error:'method_not_allowed'});
 if(req.headers.origin&&!ORIGINS.has(req.headers.origin))return send(res,403,{ok:false,error:'origin_not_allowed'});
 if(req.headers['content-type']&&!req.headers['content-type'].toLowerCase().includes('application/json'))return send(res,415,{ok:false,error:'application_json_required'});
 try{const input=await readJson(req);let r;
  if(p==='/api/perception')r=body.observe(input);
  else if(p==='/api/move')r=body.move(input);
  else if(p==='/api/hardware-status')r=body.setHardwareStatus(input);
  else if(p==='/api/sensory/observe')r=sensory.observe(input);
  else if(p==='/api/sensory/fuse')return send(res,200,{ok:true,fusion:sensory.fuse()});
  else if(p==='/api/sensory/channel-status')r=sensory.setChannelStatus(input.modality,input.status,input.reason||'');
  else if(p==='/api/sensory/permission')r=sensory.setPermission(input.device,input.status);
  else return send(res,404,{ok:false,error:'not_found'});
  return send(res,r.ok?(p==='/api/perception'||p==='/api/sensory/observe'?201:200):400,r);
 }catch(e){return send(res,e.statusCode||400,{ok:false,error:e.message||'request_failed'});}
});
server.listen(PORT,HOST,()=>console.log('HeavenzFire Avatar Body listening at http://'+HOST+':'+PORT));
server.on('error',e=>{console.error(e.message);process.exitCode=1;});
process.on('SIGINT',()=>server.close(()=>process.exit(0)));
