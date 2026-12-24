'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {normalizeRepository,scoreRepository,deduplicate,inspectTree,applyScan,buildCatalog,renderMarkdown}=require('./catalog-repositories.cjs');
const repo={id:1,name:'UnifiedField-Orchestrator',full_name:'HeavenzFire/UnifiedField-Orchestrator',owner:{login:'HeavenzFire'},html_url:'https://github.com/HeavenzFire/UnifiedField-Orchestrator',description:'Distributed quantum agent orchestration',default_branch:'main',visibility:'public',private:false,archived:false,fork:false,language:'TypeScript',license:{spdx_id:'MIT',name:'MIT License'},topics:['quantum','agents'],size:125,stargazers_count:2,forks_count:1,open_issues_count:0,updated_at:'2026-12-08T00:00:00Z',pushed_at:'2026-12-07T00:00:00Z'};
test('normalizes repository metadata without implying source or license review',()=>{const r=normalizeRepository(repo);assert.equal(r.repository,repo.full_name);assert.equal(r.language,'TypeScript');assert.equal(r.licenseSpdx,'MIT');assert.equal(r.sourceInspected,false);assert.equal(r.licenseReviewed,false);assert.equal(r.testReadiness,'not-assessed');});
test('deduplicates pages by canonical owner and repository',()=>{const r=deduplicate([[repo],[{...repo}]]);assert.equal(r.repositories.length,1);assert.deepEqual(r.duplicates,[repo.full_name]);});
test('prioritizes relevant project names and descriptions',()=>{assert.ok(scoreRepository(repo)>scoreRepository({name:'recipe-archive',description:'Personal recipes'}));});
test('detects technology manifests, test paths and workflow files from tree metadata only',()=>{const r=inspectTree({truncated:false,tree:[{type:'blob',path:'package.json'},{type:'blob',path:'src/index.ts'},{type:'blob',path:'src/worker.test.ts'},{type:'blob',path:'tests/orchestrator.test.cjs'},{type:'blob',path:'.github/workflows/ci.yml'},{type:'blob',path:'pyproject.toml'}]});assert.deepEqual(r.detectedStacks,['Node.js','Python']);assert.equal(r.testPathCount,2);assert.equal(r.workflowCount,1);assert.equal(r.treeTruncated,false);});
test('test-path discovery never marks tests as executed',()=>{const r=applyScan(normalizeRepository(repo),{status:'scanned',details:{manifestPaths:['package.json'],detectedStacks:['Node.js'],testPathCount:3,workflowCount:1}});assert.equal(r.testReadiness,'test-files-detected-not-executed');});
test('catalog exposes search coverage and leaves unscanned projects unassessed',()=>{const c=buildCatalog({pages:[[repo]],totalCount:1,generatedAt:'2026-12-08T00:00:00Z',scanLimit:1});assert.equal(c.summary.repositoryCount,1);assert.equal(c.coverage.completeForSearchResponse,true);assert.equal(c.repositories[0].testReadiness,'not-assessed');assert.equal(c.manifestScanCandidates.length,1);});
test('markdown report clearly distinguishes discovery from verification',()=>{const c=buildCatalog({pages:[[repo]],totalCount:1,generatedAt:'2026-12-08T00:00:00Z',scanLimit:1});assert.match(renderMarkdown(c),/Discovery catalog only/);assert.match(renderMarkdown(c),/test-files-detected-not-executed/);});

test('manifest candidates exclude forks, archived repositories and oversized repositories',()=>{
 const fork={...repo,name:'forked-quantum-agent',full_name:'HeavenzFire/forked-quantum-agent',fork:true};
 const archived={...repo,name:'archived-quantum-agent',full_name:'HeavenzFire/archived-quantum-agent',archived:true};
 const oversized={...repo,name:'large-quantum-agent',full_name:'HeavenzFire/large-quantum-agent',size:300000};
 const c=buildCatalog({pages:[[fork,archived,oversized,repo]],totalCount:4,scanLimit:10});
 assert.deepEqual(c.manifestScanCandidates,['HeavenzFire/UnifiedField-Orchestrator']);
});

test('recognizes named Ruby gemspecs and conventional Go/Python test filenames',()=>{
 const result=inspectTree({tree:[
  {type:'blob',path:'agent.gemspec'},
  {type:'blob',path:'worker_test.go'},
  {type:'blob',path:'test_worker.py'}
 ]});
 assert.ok(result.detectedStacks.includes('Ruby'));
 assert.equal(result.testPathCount,2);
});

test('deduplicates repository identities without regard to case',()=>{
 const variant={...repo,name:'unifiedfield-orchestrator',full_name:'heavenzfire/unifiedfield-orchestrator',owner:{login:'heavenzfire'}};
 const result=deduplicate([[repo],[variant]]);
 assert.equal(result.repositories.length,1);
 assert.deepEqual(result.duplicates,[variant.full_name]);
});

test('records the effective owner in catalog query metadata',()=>{
 const result=buildCatalog({pages:[[repo]],totalCount:1,owner:'OtherOwner'});
 assert.equal(result.source.query,'user:OtherOwner');
});
