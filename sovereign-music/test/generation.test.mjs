import test from 'node:test';
import assert from 'node:assert/strict';
import { LocalMusicAdapter } from '../src/generation.mjs';
const rights={status:'original_owned',permissions:['generate']};
test('refuses non-loopback endpoints',()=>{assert.throws(()=>new LocalMusicAdapter({endpoint:'https://example.com'}));});
test('blocks generation before network call without rights',async()=>{let called=false;const a=new LocalMusicAdapter({fetchImpl:async()=>{called=true;}});await assert.rejects(a.generate({prompt:'test',rights:{status:'unknown',permissions:[]}}),/blocked/);assert.equal(called,false);});
test('sends bounded prompt to local service',async()=>{let body;const a=new LocalMusicAdapter({fetchImpl:async(_u,o)=>{body=JSON.parse(o.body);return {ok:true,json:async()=>({jobId:'local-1'})};}});const r=await a.generate({prompt:'ambient piano',rights,durationSeconds:12});assert.equal(r.jobId,'local-1');assert.equal(body.durationSeconds,12);});
