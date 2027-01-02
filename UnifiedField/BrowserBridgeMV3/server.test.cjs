'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const{createToolApi,handleRpcMessage,TOOLS}=require('./server.cjs');
test('MCP tools validate inputs before dispatch',async()=>{const api=createToolApi({request:async()=>{throw Error('should_not_dispatch');}});const a=await api('read_tab',{tabId:-1});assert.equal(a.isError,true);assert.equal(JSON.parse(a.content[0].text).error.code,'INVALID_TAB_ID');const b=await api('navigate_tab',{tabId:1,url:'x'.repeat(4097)});assert.equal(JSON.parse(b.content[0].text).error.code,'INVALID_ARGUMENTS');});
test('unknown tool is structured error',async()=>{const api=createToolApi({request:async()=>({ok:true,data:{}})});const r=await api('read_passwords',{});assert.equal(JSON.parse(r.content[0].text).error.code,'UNKNOWN_TOOL');});

test('get_metrics returns browser counters through the bridge',async()=>{const api=createToolApi({request:async()=>({ok:true,data:{browser:{tabsRead:3,tabsNavigated:2,tabsDenied:1}}})});const r=await api('get_metrics',{});assert.deepEqual(JSON.parse(r.content[0].text),{browser:{tabsRead:3,tabsNavigated:2,tabsDenied:1}});});

test('capture_browser_evidence invokes the read-only CDP adapter without an extension session',async()=>{let options;const api=createToolApi({request:async()=>{throw Error('extension must not be called');}},async value=>{options=value;return [{schema:'heavenzfire.browser-evidence.v1',origin:'https://example.test'}];});const r=await api('capture_browser_evidence',{maxTargets:3});const value=JSON.parse(r.content[0].text);assert.equal(options.maxTargets,3);assert.equal(value.record_count,1);assert.equal(value.records[0].origin,'https://example.test');});
test('capture_browser_evidence rejects invalid limits before CDP access',async()=>{const api=createToolApi({request:async()=>({})},async()=>{throw Error('must not run');});const r=await api('capture_browser_evidence',{maxTargets:0});assert.equal(r.isError,true);assert.equal(JSON.parse(r.content[0].text).error.code,'INVALID_ARGUMENTS');});

test('MCP initialize returns BrowserBridge identity and protocol',async()=>{
 const response=await handleRpcMessage(async()=>({}),{jsonrpc:'2.0',id:1,method:'initialize'});
 assert.equal(response.result.serverInfo.name,'heavenzfire-browser-bridge');
 assert.equal(response.result.protocolVersion,'2024-11-05');
});
test('MCP tools/list publishes the five BrowserBridge tools',async()=>{
 const response=await handleRpcMessage(async()=>({}),{jsonrpc:'2.0',id:2,method:'tools/list'});
 assert.deepEqual(response.result.tools.map(tool=>tool.name),TOOLS.map(tool=>tool.name));
 assert.equal(response.result.tools.length,5);
});
test('MCP tools/call dispatches tool name and arguments',async()=>{
 let observed;
 const response=await handleRpcMessage(async(name,args)=>{observed={name,args};return{content:[{type:'text',text:'ok'}]};},
  {jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'list_tabs',arguments:{}}});
 assert.deepEqual(observed,{name:'list_tabs',args:{}});
 assert.equal(response.result.content[0].text,'ok');
});
test('MCP unknown methods return method-not-found',async()=>{
 const response=await handleRpcMessage(async()=>({}),{jsonrpc:'2.0',id:'x',method:'tools/unknown'});
 assert.equal(response.error.code,-32601);
});
test('MCP notifications remain one-way',async()=>{
 const response=await handleRpcMessage(async()=>({}),{jsonrpc:'2.0',method:'notifications/initialized'});
 assert.equal(response,null);
});
