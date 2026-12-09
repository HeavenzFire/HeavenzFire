'use strict';
const http=require('node:http'),fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const host='127.0.0.1',port=18991,token=process.env.HF_DESKTOP_MCP_TOKEN||'';
const home=process.env.USERPROFILE||process.env.HOME||'.';
const rootList=(process.env.HF_DESKTOP_ROOTS||[path.join(home,'Downloads'),path.join(home,'Documents'),path.join(home,'Desktop')].join(';')).split(';').filter(Boolean);
const max=1024*1024;let roots=[];
const tools=[
{name:'list_directory',description:'List directory contents in authorized roots.',inputSchema:{type:'object',properties:{path:{type:'string'}},required:['path']}},
{name:'read_file',description:'Read UTF-8 text file (maximum 1 MiB).',inputSchema:{type:'object',properties:{path:{type:'string'}},required:['path']}},
{name:'get_file_info',description:'Get file or directory metadata.',inputSchema:{type:'object',properties:{path:{type:'string'}},required:['path']}},
{name:'find_largest_files',description:'Find largest files under an authorized directory.',inputSchema:{type:'object',properties:{path:{type:'string'},limit:{type:'integer'}},required:['path']}},
{name:'search_files',description:'Search names under an authorized directory.',inputSchema:{type:'object',properties:{path:{type:'string'},query:{type:'string'}},required:['path','query']}},
{name:'write_file',description:'Create or replace UTF-8 text file (maximum 1 MiB).',inputSchema:{type:'object',properties:{path:{type:'string'},content:{type:'string'}},required:['path','content']}},
{name:'create_directory',description:'Create a directory under an authorized root.',inputSchema:{type:'object',properties:{path:{type:'string'}},required:['path']}}
];
const within=(p,r)=>{const x=path.relative(r,p);return !x||(!x.startsWith('..'+path.sep)&&x!=='..'&&!path.isAbsolute(x));};
const text=v=>({content:[{type:'text',text:typeof v==='string'?v:JSON.stringify(v,null,2)}]});
async function resolve(p,allowMissing=false){
 if(typeof p!=='string'||!path.isAbsolute(p))throw Error('Use an absolute path.');
 let real;try{real=await fs.realpath(p);}catch(e){if(!allowMissing||e.code!=='ENOENT')throw e;const parent=await fs.realpath(path.dirname(p));if(!roots.some(r=>within(parent,r)))throw Error('Outside authorized roots.');real=path.join(parent,path.basename(p));}
 if(!roots.some(r=>within(real,r)))throw Error('Outside authorized roots.');return real;
}
async function walk(root,visit){const todo=[root];while(todo.length){const dir=todo.pop();let es=[];try{es=await fs.readdir(dir,{withFileTypes:true});}catch{}for(const e of es){const p=path.join(dir,e.name);let s;try{s=await fs.lstat(p);}catch{continue;}if(s.isSymbolicLink())continue;await visit(p,e,s);if(e.isDirectory())todo.push(p);}}}
async function invoke(n,a){
 if(n==='list_directory'){const p=await resolve(a.path);const es=await fs.readdir(p,{withFileTypes:true});return text(await Promise.all(es.map(async e=>{const f=path.join(p,e.name),s=await fs.stat(f);return {name:e.name,path:f,type:e.isDirectory()?'directory':'file',size:s.size};})));}
 if(n==='read_file'){const p=await resolve(a.path),s=await fs.stat(p);if(!s.isFile()||s.size>max)throw Error('Not a file or exceeds 1 MiB.');const b=await fs.readFile(p);if(b.includes(0))throw Error('Binary file.');return text(b.toString('utf8'));}
 if(n==='get_file_info'){const p=await resolve(a.path),s=await fs.stat(p);return text({path:p,size:s.size,isDirectory:s.isDirectory(),modified:s.mtime.toISOString()});}
 if(n==='find_largest_files'||n==='search_files'){const p=await resolve(a.path),out=[];await walk(p,async(f,e,s)=>{if(n==='find_largest_files'&&e.isFile())out.push({path:f,size:s.size});if(n==='search_files'&&e.name.toLowerCase().includes(String(a.query).toLowerCase()))out.push({path:f,directory:e.isDirectory(),size:s.size});});if(n==='find_largest_files')out.sort((x,y)=>y.size-x.size);return text(out.slice(0,Math.min(50,Math.max(1,a.limit||20))));}
 if(n==='write_file'){if(typeof a.content!=='string'||Buffer.byteLength(a.content)>max)throw Error('Text content exceeds 1 MiB.');const p=await resolve(a.path,true);await fs.writeFile(p,a.content,{encoding:'utf8'});return text({written:p});}
 if(n==='create_directory'){const p=await resolve(a.path,true);await fs.mkdir(p,{recursive:true});return text({created:p});}
 throw Error('Unknown tool.');
}
async function body(req){let b='';for await(const c of req){b+=c;if(b.length>2*max)throw Error('Request too large.');}return JSON.parse(b);}
function reply(res,status,obj){res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(obj===null?'':JSON.stringify(obj));}
async function main(){
 if(token.length<32)throw Error('Set HF_DESKTOP_MCP_TOKEN to a random secret of at least 32 characters.');
 for(const r of rootList){try{const p=await fs.realpath(r);if((await fs.stat(p)).isDirectory())roots.push(p);}catch{}}
 if(!roots.length)throw Error('No valid authorized folders found.');
 const server=http.createServer(async(req,res)=>{
  if(req.url!=='/mcp')return reply(res,404,{error:'not_found'});
  if(req.method!=='POST')return reply(res,405,{error:'post_required'});
  const auth=String(req.headers.authorization||'').slice(7),a=Buffer.from(auth),b=Buffer.from(token);
  if(!String(req.headers.authorization||'').startsWith('Bearer ')||a.length!==b.length||!crypto.timingSafeEqual(a,b))return reply(res,401,{error:'unauthorized'});
  let m;try{m=await body(req);}catch(e){return reply(res,400,{error:e.message});}
  const notification=!Object.prototype.hasOwnProperty.call(m,'id');
  try{
   let result;
   if(m.method==='initialize')result={protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'heavenzfire-desktop',version:'0.1.0'}};
   else if(m.method==='ping')result={};
   else if(m.method==='tools/list')result={tools};
   else if(m.method==='tools/call')result=await invoke(m.params.name,m.params.arguments||{});
   else if(m.method.startsWith('notifications/'))return reply(res,202,null);
   else return reply(res,200,{jsonrpc:'2.0',id:m.id,error:{code:-32601,message:'Method not found'}});
   return reply(res,notification?202:200,notification?null:{jsonrpc:'2.0',id:m.id,result});
  }catch(e){return reply(res,200,{jsonrpc:'2.0',id:m.id,error:{code:-32000,message:e.message}});}
 });
 server.listen(port,host,()=>process.stdout.write(JSON.stringify({ready:true,host,port,roots,transport:'streamable-http'})+'\\n'));
}
main().catch(e=>{process.stderr.write(e.stack+'\\n');process.exit(1);});
