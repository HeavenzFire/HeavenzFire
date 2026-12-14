'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {createSigilResolver}=require('./sigil-registry.cjs');

test('Sophia resolver loads all canonical identities from the shared registry',()=>{
 const resolver=createSigilResolver();
 assert.equal(resolver.registryId,'HF-SIGIL-REGISTRY-W3-1');
 assert.equal(resolver.list().length,11);
 assert.equal(resolver.get('sophia').name,'Sophia');
 assert.equal(resolver.get('lilith').name,'Lilith');
 assert.match(resolver.readSvg('sophia'),/<svg .*viewBox="0 0 100 100"/);
 assert.throws(()=>resolver.get('../registry'),/Unknown canonical sigil/);
});
test('Sophia Room snapshot exposes registry identity metadata and exact SVG master',()=>{
 const os=require('node:os'),fs=require('node:fs');
 const {createSophiaRoom}=require('./sophia-room.cjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hf-sigil-sophia-'));
 try{
  const room=createSophiaRoom({ledgerPath:path.join(dir,'ledger.jsonl')});
  const identity=room.snapshot().identity;
  assert.deepEqual({id:identity.canonicalId,name:identity.displayName,registry:identity.registryId,asset:identity.asset},
   {id:'sophia',name:'Sophia',registry:'HF-SIGIL-REGISTRY-W3-1',asset:'assets/sophia.svg'});
  assert.match(room.readSigilSvg('sophia'),/stroke-width="4"/);
  assert.equal(room.resolveSigil('lilith').id,'lilith');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
