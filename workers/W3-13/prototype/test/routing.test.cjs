'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),os=require('node:os'),path=require('node:path');
const {createRouter}=require('../lib/router.cjs');
test('task type routes to configured code model',async t=>{
 const fake=http.createServer(async(q,r)=>{let raw='';for await(const c of q)raw+=c;const b=JSON.parse(raw);r.setHeader('content-type','application/json');if(q.url==='/api/chat')return r.end(JSON.stringify({model:b.model,message:{content:'ok'},done:true}));r.statusCode=404;r.end('{}');});
 await new Promise(ok=>fake.listen(0,'127.0.0.1',ok));t.after(()=>new Promise(ok=>fake.close(ok)));
 const app=createRouter({ollamaUrl:'http://127.0.0.1:'+fake.address().port,codeModel:'coder-test:latest',ledgerPath:path.join(os.tmpdir(),'w313-route-'+Date.now()+'.jsonl')});
 const address=await app.listen(0);t.after(()=>app.close());
 const response=await fetch('http://127.0.0.1:'+address.port+'/v1/tasks',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({task_type:'code',input:'return 1'})});
 const result=await response.json();assert.equal(response.status,200);assert.equal(result.model,'coder-test:latest');
});
