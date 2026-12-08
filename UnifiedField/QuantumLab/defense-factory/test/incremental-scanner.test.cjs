'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {scanRepositoryParallel}=require('../src/incremental-scanner.cjs');
test('parallel cold scan finds expected matches and warm scan reuses findings',async()=>{
 const parent=fs.mkdtempSync(path.join(os.tmpdir(),'hfdf-parallel-')),root=path.join(parent,'repo'),cache=path.join(parent,'cache','index.json'),src=path.join(root,'src');
 fs.mkdirSync(src,{recursive:true});
 try{
  const sink='inner'+'HTML';
  for(let i=0;i<40;i++){const body=i%5===0?'const el = {}; el.'+sink+' = "x";\n':'const value = '+i+';\n';fs.writeFileSync(path.join(src,'f'+i+'.js'),body);}
  const cold=await scanRepositoryParallel({root,cachePath:cache,workers:4,maxFileBytes:1024*1024});
  assert.equal(cold.summary.filesHashed,40);assert.equal(cold.summary.findings,8);assert.equal(cold.performance.cacheHits,0);assert.equal(cold.scanner.workers,4);
  const warm=await scanRepositoryParallel({root,cachePath:cache,workers:4,maxFileBytes:1024*1024});
  assert.equal(warm.summary.findings,8);assert.equal(warm.performance.cacheHits,40);assert.equal(warm.performance.cacheMisses,0);
  fs.writeFileSync(path.join(src,'f0.js'),'const safe = true;\n');fs.rmSync(path.join(src,'f1.js'));
  const changed=await scanRepositoryParallel({root,cachePath:cache,workers:4,maxFileBytes:1024*1024});
  assert.equal(changed.summary.filesHashed,39);assert.equal(changed.summary.findings,7);assert.equal(changed.performance.cacheMisses,1);assert.equal(changed.performance.deletedFiles,1);
 }finally{fs.rmSync(parent,{recursive:true,force:true});}
});
test('parallel scanner rejects invalid root',async()=>{await assert.rejects(scanRepositoryParallel({root:path.join(os.tmpdir(),'hfdf-does-not-exist-'+Date.now())}),/existing directory/);});
