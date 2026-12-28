'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const{createToolApi}=require('./server.cjs');
test('MCP tools validate inputs before dispatch',async()=>{const api=createToolApi({request:async()=>{throw Error('should_not_dispatch');}});const a=await api('read_tab',{tabId:-1});assert.equal(a.isError,true);assert.equal(JSON.parse(a.content[0].text).error.code,'INVALID_TAB_ID');const b=await api('navigate_tab',{tabId:1,url:'x'.repeat(4097)});assert.equal(JSON.parse(b.content[0].text).error.code,'INVALID_ARGUMENTS');});
test('unknown tool is structured error',async()=>{const api=createToolApi({request:async()=>({ok:true,data:{}})});const r=await api('read_passwords',{});assert.equal(JSON.parse(r.content[0].text).error.code,'UNKNOWN_TOOL');});

test('get_metrics returns browser counters through the bridge',async()=>{const api=createToolApi({request:async()=>({ok:true,data:{browser:{tabsRead:3,tabsNavigated:2,tabsDenied:1}}})});const r=await api('get_metrics',{});assert.deepEqual(JSON.parse(r.content[0].text),{browser:{tabsRead:3,tabsNavigated:2,tabsDenied:1}});});
