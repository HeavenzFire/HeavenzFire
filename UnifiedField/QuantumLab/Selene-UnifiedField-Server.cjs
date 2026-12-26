'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const HOST='127.0.0.1',PORT=Number(process.env.SOPHIA_PORT||8801),ROOT=__dirname;
const BRAIN='http://127.0.0.1:8797';
const routes=new Map([
 ['/api/selene/state',['GET','/api/state']],['/api/selene/memory',['GET','/api/memory']],
 ['/api/selene/chat',['POST','/api/chat']],['/api/selene/goal',['POST','/api/goal']],
 ['/api/selene/sense',['POST','/api/sense']],
 ['/api/selene/body/state',['GET','/api/body/state']],
 ['/api/selene/body/events',['GET','/api/body/events']],
 ['/api/selene/body/observations',['GET','/api/body/observations']],
 ['/api/selene/body/move',['POST','/api/body/move']],
 ['/api/selene/body/perception',['POST','/api/body/perception']],
 ['/api/selene/body/hardware-status',['POST','/api/body/hardware-status']],
 ['/api/selene/vision/health',['GET','/api/vision/health']],
 ['/api/selene/vision/analyze',['POST','/api/vision/analyze']],
 ['/api/selene/health',['GET','/api/health']]
]);
function send(res,status,body,type='application/json; charset=utf-8'){res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(body);}
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1:'+PORT);
 if(req.method==='GET'&&(url.pathname==='/'||url.pathname==='/selene'||url.pathname==='/selene.html')){
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'"});
  return fs.createReadStream(path.join(ROOT,'Selene-HeavenzFire.html')).pipe(res);
 }
 if(req.method==='GET'&&url.pathname==='/selene-integration.js'){
  res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  return fs.createReadStream(path.join(ROOT,'Selene-UnifiedField-Integration.js')).pipe(res);
 }
 if(req.method==='GET'&&url.pathname==='/sophia-resonance.js'){const file=path.join(ROOT,'sophia-resonance.js');if(!fs.existsSync(file))return send(res,404,JSON.stringify({ok:false,error:'sophia_resonance_module_missing'}));res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});return fs.createReadStream(file).pipe(res);}
 if(req.method==='GET'&&url.pathname==='/sophia-3d-avatar.js'){const file=path.join(ROOT,'sophia-3d-avatar.js');if(!fs.existsSync(file))return send(res,404,JSON.stringify({ok:false,error:'sophia_3d_module_missing'}));res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});return fs.createReadStream(file).pipe(res);}
 if(req.method==='GET'&&url.pathname==='/vendor/three.core.js'){const file=path.join(ROOT,'vendor','three.core.js');if(!fs.existsSync(file))return send(res,404,JSON.stringify({ok:false,error:'three_core_runtime_missing'}));res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'});return fs.createReadStream(file).pipe(res);}
 if(req.method==='GET'&&url.pathname==='/vendor/three.module.js'){const file=path.join(ROOT,'vendor','three.module.js');if(!fs.existsSync(file))return send(res,404,JSON.stringify({ok:false,error:'three_runtime_missing'}));res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'public, max-age=86400','X-Content-Type-Options':'nosniff'});return fs.createReadStream(file).pipe(res);} if(req.method==='GET'&&url.pathname==='/sophia-avatar.mp4'){
  const file=path.join(ROOT,'sophia-avatar.mp4');if(!fs.existsSync(file))return send(res,404,JSON.stringify({ok:false,error:'sophia_video_asset_missing',expected:file}));
  const stat=fs.statSync(file),range=req.headers.range;res.setHeader('Accept-Ranges','bytes');res.setHeader('Content-Type','video/mp4');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  if(range){const m=/bytes=(\d*)-(\d*)/.exec(range);if(!m)return send(res,416,'');const start=m[1]?Number(m[1]):0,end=m[2]?Math.min(Number(m[2]),stat.size-1):stat.size-1;if(start>end||start>=stat.size)return send(res,416,'');res.writeHead(206,{'Content-Range':'bytes '+start+'-'+end+'/'+stat.size,'Content-Length':end-start+1});return fs.createReadStream(file,{start,end}).pipe(res);}
  res.writeHead(200,{'Content-Length':stat.size});return fs.createReadStream(file).pipe(res);
 }
 if(req.method==='GET'&&url.pathname==='/health')return send(res,200,JSON.stringify({ok:true,service:'SOPHIA Unified Field Interface',host:HOST,port:PORT,brain:'http://127.0.0.1:8797',body:'proxied through Digital Brain',mode:'loopback integration'}));
 const route=routes.get(url.pathname);
 if(route&&route[0]===req.method){
  try{
   const chunks=[];let size=0;
   if(req.method==='POST')for await(const chunk of req){size+=chunk.length;if(size>262144)return send(res,413,JSON.stringify({ok:false,error:'request_too_large'}));chunks.push(chunk);}
   const headers={Accept:'application/json'};
   if(req.headers['content-type'])headers['Content-Type']=req.headers['content-type'];
   const init={method:req.method,headers,signal:AbortSignal.timeout(15000)};
   if(req.method==='POST')init.body=Buffer.concat(chunks);
   const upstream=await fetch(BRAIN+route[1]+url.search,init);
   const body=Buffer.from(await upstream.arrayBuffer());
   return send(res,upstream.status,body,upstream.headers.get('content-type')||'application/json; charset=utf-8');
  }catch(error){return send(res,503,JSON.stringify({ok:false,error:'unified_field_upstream_unavailable',detail:String(error.message||error).slice(0,180)}));}
 }
 if(req.method!=='GET')return send(res,405,JSON.stringify({ok:false,error:'method_not_allowed'}));
 return send(res,404,JSON.stringify({ok:false,error:'not_found'}));
});
server.listen(PORT,HOST,()=>console.log('SOPHIA Unified Field Interface listening at http://'+HOST+':'+PORT));
process.on('SIGINT',()=>server.close(()=>process.exit(0)));
