'use strict';
const fs = require('node:fs');
const path = require('node:path');
const API = 'https://api.github.com';
const OWNER = process.env.HF_CATALOG_OWNER || 'HeavenzFire';
const PAGE_SIZE = 100;
const MAX_PAGES = 10;
const SCAN_LIMIT = Number(process.env.HF_MANIFEST_SCAN_LIMIT || 40);
const RULES = [
 ['Node.js', /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/i],
 ['Python', /(^|\/)(pyproject\.toml|setup\.py|setup\.cfg|requirements[^/]*\.txt|Pipfile|poetry\.lock)$/i],
 ['Go', /(^|\/)(go\.mod|go\.sum)$/i],
 ['Rust', /(^|\/)(Cargo\.toml|Cargo\.lock)$/i],
 ['Java/JVM', /(^|\/)(pom\.xml|build\.gradle(\.kts)?|settings\.gradle(\.kts)?)$/i],
 ['.NET', /\.(sln|csproj|fsproj|vbproj)$/i],
 ['PHP', /(^|\/)(composer\.json|composer\.lock)$/i],
 ['Ruby', /(^|\/)(Gemfile|[^/]+\.gemspec)$/i],
 ['Elixir', /(^|\/)(mix\.exs|mix\.lock)$/i],
 ['Dart/Flutter', /(^|\/)pubspec\.yaml$/i],
 ['Swift', /(^|\/)(Package\.swift|Podfile)$/i],
 ['C/C++', /(^|\/)(CMakeLists\.txt|Makefile|meson\.build)$/i],
 ['Docker', /(^|\/)(Dockerfile|docker-compose\.ya?ml|compose\.ya?ml)$/i]
];
const TEST_PATH = /(^|\/)(__tests__|tests?|spec)(\/|$)|(^|\/)[^/]+\.(test|spec)\.[^.]+$|(^|\/)(pytest\.ini|tox\.ini|jest\.config\.[^/]+|vitest\.config\.[^/]+)$|(^|\/)[^/]+_test\.go$|(^|\/)test_[^/]+\.py$/i;
const WORKFLOW_PATH = /^\.github\/workflows\/[^/]+\.ya?ml$/i;
const TERMS = ['unifiedfield','unified-field','quantum','orchestrator','browser','peerlink','swarm','agent','energy','ollama','gateway','pantheon','elysium','neural','fabric','heavenzfire','qwen','gemma'];

function normalizeRepository(r) {
 const owner = r.owner?.login || r.full_name?.split('/')[0] || OWNER;
 const name = r.name || r.full_name?.split('/')[1];
 if (!name) throw new Error('Repository result missing name');
 const full = r.full_name || owner + '/' + name;
 return {
  repository: full, name, owner, htmlUrl: r.html_url || 'https://github.com/' + full,
  description: r.description || null, defaultBranch: r.default_branch || null,
  visibility: r.visibility || (r.private ? 'private' : 'public'), private: !!r.private,
  archived: !!r.archived, fork: !!r.fork, language: r.language || null,
  licenseSpdx: r.license?.spdx_id || null, licenseName: r.license?.name || null,
  topics: Array.isArray(r.topics) ? r.topics : [], sizeKb: Number.isFinite(r.size) ? r.size : null,
  stars: r.stargazers_count || 0, forks: r.forks_count || 0, openIssues: r.open_issues_count ?? null,
  createdAt: r.created_at || null, updatedAt: r.updated_at || null, pushedAt: r.pushed_at || null,
  sourceInspected: false, licenseReviewed: false, testReadiness: 'not-assessed',
  manifestScan: {status:'not-scanned',manifestPaths:[],detectedStacks:[],testPathCount:null,workflowCount:null}
 };
}
function scoreRepository(r) {
 const s = ((r.name||'')+' '+(r.description||'')+' '+(r.topics||[]).join(' ')).toLowerCase();
 let score = TERMS.reduce((n,t)=>n+(s.includes(t)?((t==='heavenzfire'||t==='unifiedfield')?5:2):0),0);
 if (r.repository === OWNER + '/HeavenzFire') score += 100;
 if (r.fork) score -= 8;
 if (r.archived) score -= 20;
 return score;
}
function deduplicate(pages) {
 const map = new Map(), duplicates = [];
 for (const page of pages) for (const raw of page) {
  const r = normalizeRepository(raw);
  const identity = r.repository.toLowerCase();
  if (map.has(identity)) duplicates.push(r.repository);
  else map.set(identity,r);
 }
 return {repositories:[...map.values()],duplicates:[...new Set(duplicates)].sort()};
}
function inspectTree(tree) {
 const paths = (tree.tree||[]).filter(x=>x.type==='blob'&&typeof x.path==='string').map(x=>x.path);
 const manifests=[], stacks=new Set();
 for (const p of paths) for (const [stack,re] of RULES) if (re.test(p)) {manifests.push(p);stacks.add(stack);break;}
 const tests=paths.filter(p=>TEST_PATH.test(p)), workflows=paths.filter(p=>WORKFLOW_PATH.test(p));
 return {manifestPaths:manifests.sort(),detectedStacks:[...stacks].sort(),testPathCount:tests.length,testPathExamples:tests.slice(0,25).sort(),workflowCount:workflows.length,workflowPaths:workflows.slice(0,25).sort(),treeEntryCount:paths.length,treeTruncated:!!tree.truncated};
}
function applyScan(repo,scan) {
 repo.manifestScan=Object.assign({status:scan.status},scan.details||{});
 repo.testReadiness=scan.status==='scanned'?(scan.details.testPathCount?'test-files-detected-not-executed':'no-test-files-detected'):'not-assessed';
 return repo;
}
function buildCatalog({pages,totalCount,incompleteResults=false,generatedAt=new Date().toISOString(),scanLimit=SCAN_LIMIT,owner=OWNER}) {
 const d=deduplicate(pages), repos=d.repositories, languages={},licenses={};
 for (const r of repos) {
  const l=r.language||'Not reported', x=r.licenseSpdx||'No SPDX license reported';
  languages[l]=(languages[l]||0)+1; licenses[x]=(licenses[x]||0)+1;
 }
 const candidates=repos.filter(r=>!r.archived&&!r.fork&&r.defaultBranch&&(r.sizeKb===null||r.sizeKb<=250000)).map(r=>({repository:r.repository,score:scoreRepository(r)})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.repository.localeCompare(b.repository)).slice(0,scanLimit).map(x=>x.repository);
 return {
  schema:'heavenzfire.repository-intelligence-catalog.v1',generatedAt,
  source:{provider:'GitHub REST Search API',query:'user:'+owner,pageSize:PAGE_SIZE,maxPages:MAX_PAGES},
  coverage:{searchTotalCount:Number.isInteger(totalCount)?totalCount:null,returnedCount:repos.length,duplicateCount:d.duplicates.length,duplicateRepositories:d.duplicates,incompleteResults:!!incompleteResults,searchApiCapReached:Number.isInteger(totalCount)&&totalCount>PAGE_SIZE*MAX_PAGES,completeForSearchResponse:Number.isInteger(totalCount)&&repos.length>=Math.min(totalCount,PAGE_SIZE*MAX_PAGES)&&!incompleteResults,
   caveats:['GitHub search is indexed and does not prove every owned repository is visible or indexed.','Manifest scans inspect tree paths only; they do not download or execute source.','Detected test files do not prove tests pass.','License metadata is not a legal compatibility review.','Forks and archived repositories are not automatically eligible for execution.']},
  summary:{repositoryCount:repos.length,archivedCount:repos.filter(r=>r.archived).length,forkCount:repos.filter(r=>r.fork).length,privateCount:repos.filter(r=>r.private).length,publicCount:repos.filter(r=>!r.private).length,languageCounts:Object.fromEntries(Object.entries(languages).sort((a,b)=>b[1]-a[1])),licenseCounts:Object.fromEntries(Object.entries(licenses).sort((a,b)=>b[1]-a[1])),manifestScanPlanned:candidates.length,manifestScanLimit:scanLimit},
  manifestScanCandidates:candidates,repositories:repos.sort((a,b)=>a.repository.localeCompare(b.repository))
 };
}
function renderMarkdown(c) {
 const rows=c.repositories.map(r=>'| ['+r.repository+']('+r.htmlUrl+') | '+(r.language||'Not reported')+' | '+(r.licenseSpdx||'Not reported')+' | '+r.archived+' | '+r.fork+' | '+(r.pushedAt||'Unknown')+' | '+r.testReadiness+' |');
 const scanned=c.repositories.filter(r=>r.manifestScan.status!=='not-scanned').map(r=>'| '+r.repository+' | '+r.manifestScan.status+' | '+((r.manifestScan.detectedStacks||[]).join(', ')||'None detected')+' | '+(r.manifestScan.testPathCount??'n/a')+' | '+(r.manifestScan.workflowCount??'n/a')+' |');
 return ['# HeavenzFire Repository Intelligence Catalog','','Generated: '+c.generatedAt,'','## Coverage','',
  '- Query: '+c.source.query,'- Search total: '+c.coverage.searchTotalCount,'- Unique results: '+c.summary.repositoryCount,'- Duplicates: '+c.coverage.duplicateCount,'- Incomplete search flag: '+c.coverage.incompleteResults,'- Complete for returned search scope: '+c.coverage.completeForSearchResponse,'- Manifest scans planned: '+c.summary.manifestScanPlanned,'',
  '> Discovery catalog only. Tree inspection does not execute code or establish that tests pass.','',
  '## Language counts','','| Language | Repositories |','|---|---:|',
  ...Object.entries(c.summary.languageCounts).map(x=>'| '+x[0]+' | '+x[1]+' |'),'',
  '## Manifest scans','','| Repository | Status | Stacks | Test paths | Workflows |','|---|---|---|---:|---:|',...scanned,'',
  '## Repository metadata','','| Repository | Language | License metadata | Archived | Fork | Last pushed | Test readiness |','|---|---|---|---|---|---|---|',...rows,'',
  '## Interpretation','','- test-files-detected-not-executed means matching test paths were found; tests were not run.','- no-test-files-detected does not prove that no tests exist.','- not-assessed means no manifest tree scan completed.','- No repository is automatically trusted, installed, built, or executed.'].join('\n')+'\n';
}
async function fetchJson(url,token,fetchImpl=fetch) {
 const headers={Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'HeavenzFire-Repository-Intelligence'};
 if(token) headers.Authorization='Bearer '+token;
 const res=await fetchImpl(url,{headers,signal:AbortSignal.timeout(30000)});
 if(!res.ok) throw new Error('GitHub API '+res.status+' for '+url+': '+(await res.text()).slice(0,400));
 return res.json();
}
async function mapLimit(items,limit,fn) {
 const out=new Array(items.length);let next=0;
 async function worker(){while(true){const i=next++;if(i>=items.length)return;out[i]=await fn(items[i],i);}}
 await Promise.all(Array.from({length:Math.min(limit,items.length)},worker));return out;
}
async function collectSearchPages({owner=OWNER,token=process.env.GITHUB_TOKEN,fetchImpl=fetch,maxPages=MAX_PAGES}) {
 const pages=[];let totalCount=null,incompleteResults=false,returned=0;
 for(let page=1;page<=maxPages;page++){
  const url=API+'/search/repositories?q='+encodeURIComponent('user:'+owner)+'&per_page='+PAGE_SIZE+'&page='+page+'&sort=updated&order=desc';
  const data=await fetchJson(url,token,fetchImpl);
  if(!Array.isArray(data.items))throw new Error('Search response missing items array');
  if(totalCount===null)totalCount=data.total_count;
  incompleteResults=incompleteResults||!!data.incomplete_results;
  pages.push(data.items);returned+=data.items.length;
  if(data.items.length<PAGE_SIZE||returned>=totalCount)break;
 }
 return {pages,totalCount,incompleteResults};
}
async function scanTree(repo,token,fetchImpl=fetch) {
 if(repo.archived)return {status:'skipped-archived',details:{}};
 if(repo.fork)return {status:'skipped-fork',details:{}};
 if(!repo.defaultBranch)return {status:'skipped-no-default-branch',details:{}};
 if(repo.sizeKb!==null&&repo.sizeKb>250000)return {status:'skipped-large-repository',details:{sizeKb:repo.sizeKb}};
 const safeSlug=repo.repository.split('/').map(encodeURIComponent).join('/');
 const url=API+'/repos/'+safeSlug+'/git/trees/'+encodeURIComponent(repo.defaultBranch)+'?recursive=1';
 try{return {status:'scanned',details:inspectTree(await fetchJson(url,token,fetchImpl))};}
 catch(e){return {status:'scan-error',details:{error:String(e.message||e).slice(0,400)}};}
}
async function generateCatalog(options={}) {
 const owner=options.owner||OWNER,token=options.token||process.env.GITHUB_TOKEN,fetchImpl=options.fetchImpl||fetch;
 const search=await collectSearchPages({owner,token,fetchImpl});
 const catalog=buildCatalog({...search,owner,scanLimit:options.scanLimit??SCAN_LIMIT});
 const byName=new Map(catalog.repositories.map(r=>[r.repository,r]));
 const targets=catalog.manifestScanCandidates.map(n=>byName.get(n)).filter(Boolean);
 const results=await mapLimit(targets,5,r=>scanTree(r,token,fetchImpl));
 targets.forEach((r,i)=>applyScan(r,results[i]));
 catalog.repositories.sort((a,b)=>a.repository.localeCompare(b.repository));
 catalog.summary.manifestScanned=catalog.repositories.filter(r=>r.manifestScan.status==='scanned').length;
 catalog.summary.manifestScanErrors=catalog.repositories.filter(r=>r.manifestScan.status==='scan-error').length;
 catalog.summary.manifestScanSkipped=targets.length-catalog.summary.manifestScanned-catalog.summary.manifestScanErrors;
 catalog.summary.testFilesDetected=catalog.repositories.filter(r=>r.testReadiness==='test-files-detected-not-executed').length;
 return catalog;
}
function main() {
 const out=path.resolve(process.env.HF_CATALOG_OUT_DIR||process.cwd());fs.mkdirSync(out,{recursive:true});
 generateCatalog().then(c=>{
  const json=path.join(out,'repository-intelligence-catalog.json'),md=path.join(out,'repository-intelligence-catalog.md');
  fs.writeFileSync(json,JSON.stringify(c,null,2)+'\n');fs.writeFileSync(md,renderMarkdown(c));
  process.stdout.write(JSON.stringify({json,markdown:md,summary:c.summary,coverage:c.coverage},null,2)+'\n');
  if(c.coverage.incompleteResults||c.coverage.duplicateCount>0||!c.repositories.length)process.exitCode=1;
 }).catch(e=>{process.stderr.write(String(e.stack||e)+'\n');process.exitCode=1;});
}
if(require.main===module)main();
module.exports={normalizeRepository,scoreRepository,deduplicate,inspectTree,applyScan,buildCatalog,renderMarkdown,collectSearchPages,scanTree,generateCatalog};
