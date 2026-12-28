'use strict';
const http=require('node:http');
const {WorkerFleet}=require('./fleet.cjs');
function createOnlineCoordinator({token,port=18820,host='127.0.0.1',fleet=new WorkerFleet()}={}){
 if(typeof token!=='string'||token.length<32)throw new Error('HF_ONLINE_FLEET_TOKEN must be 32+ characters.');
 const server=http.createServer((req,res)=>{
  const send=(status,obj)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(obj));};
  if(req.headers.authorization!=='Bearer '+token)return send(401,{ok:false,error:{code:'UNAUTHORIZED'}});
  if(req.method==='GET'&&req.url==='/v1/metrics')return send(200,{ok:true,data:fleet.metrics()});
  if(req.method!=='POST')return send(405,{ok:false,error:{code:'METHOD_NOT_ALLOWED'}});
  let body='';req.on('data',chunk=>{body+=chunk;if(body.length>8192){req.destroy();}});
  req.on('end',()=>{let p;try{p=JSON.parse(body||'{}');}catch{return send(400,{ok:false,error:{code:'INVALID_JSON'}});}
   let result;
   if(req.url==='/v1/register')result=fleet.registerOnline(p.workerId,p.capabilities||[]);
   else if(req.url==='/v1/heartbeat')result=fleet.heartbeatOnline(p.workerId);
   else if(req.url==='/v1/route')result=fleet.route(p.task||{});
   else if(req.url==='/v1/complete')result=fleet.complete(p.workerId,{failed:p.failed===true});
   else if(req.url==='/v1/local/register')result=fleet.registerLocal(p.workerId);
   else if(req.url==='/v1/local/start')result=fleet.startLocal(p.workerId);
   else if(req.url==='/v1/local/stop')result=fleet.stopLocal(p.workerId);
   else return send(404,{ok:false,error:{code:'NOT_FOUND'}});
   return send(result.ok?200:429,{ok:result.ok,...(result.ok?{data:result}:{error:{code:result.code,cap:result.cap}})});
  });
 });
 return{fleet,server,listen:()=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,()=>resolve(server.address()));}),close:()=>new Promise((resolve,reject)=>{server.close(error=>error?reject(error):resolve());if(typeof server.closeAllConnections==='function')server.closeAllConnections();})};
}
if(require.main===module){const token=process.env.HF_ONLINE_FLEET_TOKEN||'';const c=createOnlineCoordinator({token,host:process.env.HF_ONLINE_FLEET_HOST||'127.0.0.1',port:Number(process.env.HF_ONLINE_FLEET_PORT||18820)});c.listen().then(a=>process.stderr.write('Online fleet coordinator listening '+a.address+':'+a.port+'; use authenticated TLS reverse proxy for remote access.\n')).catch(e=>{process.stderr.write(String(e)+'\n');process.exitCode=1;});}
module.exports={createOnlineCoordinator};
