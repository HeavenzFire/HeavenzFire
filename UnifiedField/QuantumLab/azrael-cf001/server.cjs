'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {CF001}=require('./core.cjs'),HOST='127.0.0.1',PORT=18842,DATA=path.join(__dirname,'data');
fs.mkdirSync(DATA,{recursive:true});const cf=new CF001(DATA);
function send(res,code,obj){const b=JSON.stringify(obj);res.writeHead(code,{'content-type':'application/json; charset=utf-8','content-length':Buffer.byteLength(b),'cache-control':'no-store','x-content-type-options':'nosniff'});res.end(b);}
async function body(req){let s='';for await(const c of req){s+=c;if(Buffer.byteLength(s)>8192)throw Error('body too large');}return JSON.parse(s||'{}');}
const server=http.createServer(async(req,res)=>{try{const u=new URL(req.url,'http://127.0.0.1');if(req.method==='GET'&&u.pathname==='/health')return send(res,200,cf.status());if(req.method==='GET'&&u.pathname==='/api/registry')return send(res,200,{records:cf.list()});if(req.method==='GET'&&u.pathname==='/api/ledger/verify')return send(res,200,cf.ledger.verify());if(req.method==='POST'&&u.pathname==='/api/command')return send(res,200,{result:cf.command(await body(req))});return send(res,404,{error:'not found'});}catch(e){return send(res,400,{error:e.message});}});
if(require.main===module)server.listen(PORT,HOST,()=>console.log('AZRAEL CF-001 listening on http://'+HOST+':'+PORT));
module.exports={server,cf};
