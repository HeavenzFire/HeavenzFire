/* HeavenzFire Integrity Gatekeeper service worker. Owned origins only. */
'use strict';
const VERSION='hf-ig-sw-1.0.0', PREFIX='hf-ig-sw-';
const CACHE_NAMES={precache:`${PREFIX}${VERSION}-precache`,pages:`${PREFIX}${VERSION}-pages`,assets:`${PREFIX}${VERSION}-assets`};
const PRECACHE_URLS=['/offline.html'], MAX_RUNTIME_ENTRIES=80;
const TELEMETRY_ROUTES=[
{name:'rgstr',pattern:/(?:^|\/)rgstr(?:\/|$)/i,status:204,body:null},
{name:'flush',pattern:/(?:^|\/)flush(?:\/|$)/i,status:204,body:null},
{name:'vitals',pattern:/(?:^|\/)vitals(?:\/|$)/i,status:204,body:null},
{name:'statsig',pattern:/(?:^|\/)statsig(?:\/|$)/i,status:200,body:{success:true,synthetic:true,policy:'local-telemetry-denial'}},
{name:'beacon',pattern:/(?:^|\/)beacon(?:\/|$)/i,status:204,body:null}
];
function matchTelemetry(inputUrl,origin){const url=inputUrl instanceof URL?inputUrl:new URL(inputUrl,origin);if(url.origin!==origin)return null;return TELEMETRY_ROUTES.find(r=>r.pattern.test(url.pathname))||null;}
function syntheticResponse(route){const headers=new Headers({'Cache-Control':'no-store','X-HF-Synthetic':'1'});if(route.body===null)return new Response(null,{status:route.status,headers});headers.set('Content-Type','application/json; charset=utf-8');return new Response(JSON.stringify(route.body),{status:route.status,headers});}
function isCacheable(response){if(!response||!response.ok||response.type!=='basic')return false;const cc=response.headers.get('Cache-Control')||'',vary=response.headers.get('Vary')||'',directives=cc.toLowerCase().split(',').map(x=>x.trim().split('=')[0]);return directives.includes('public')&&!directives.includes('private')&&!directives.includes('no-store')&&vary.trim()!=='*'&&!response.headers.has('Set-Cookie');}
function isStaticAsset(request){return ['script','style','font'].includes(request.destination)||/\.(?:js|mjs|css|woff2?|ttf|otf)$/i.test(new URL(request.url).pathname);}
async function trimCache(name){const c=await caches.open(name),keys=await c.keys();if(keys.length>MAX_RUNTIME_ENTRIES)await Promise.all(keys.slice(0,keys.length-MAX_RUNTIME_ENTRIES).map(k=>c.delete(k)));}
async function cacheFirst(req){const c=await caches.open(CACHE_NAMES.assets),hit=await c.match(req);if(hit)return hit;const res=await fetch(req);if(isCacheable(res)){await c.put(req,res.clone());await trimCache(CACHE_NAMES.assets);}return res;}
async function networkFirst(req){const c=await caches.open(CACHE_NAMES.pages);try{const res=await fetch(req);if(isCacheable(res)){await c.put(req,res.clone());await trimCache(CACHE_NAMES.pages);}return res;}catch(_e){return(await c.match(req))||(await caches.match('/offline.html'))||new Response('Offline',{status:503,headers:{'Content-Type':'text/plain'}});}}
async function staleWhileRevalidate(req){const c=await caches.open(CACHE_NAMES.assets),hit=await c.match(req);const refresh=fetch(req).then(async res=>{if(isCacheable(res)){await c.put(req,res.clone());await trimCache(CACHE_NAMES.assets);}return res;});if(hit){refresh.catch(()=>{});return hit;}try{return await refresh;}catch(_e){return new Response('',{status:503});}}
if(typeof self!=='undefined'&&self.addEventListener){
self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(CACHE_NAMES.precache);await c.addAll(PRECACHE_URLS);})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{const keys=await caches.keys();await Promise.all(keys.filter(k=>k.startsWith(PREFIX)&&!Object.values(CACHE_NAMES).includes(k)).map(k=>caches.delete(k)));await self.clients.claim();})()));
self.addEventListener('message',e=>{if(e.data?.type==='HF_SKIP_WAITING')e.waitUntil(self.skipWaiting());if(e.data?.type==='HF_GET_VERSION'&&e.ports?.[0])e.ports[0].postMessage({version:VERSION,cacheNames:CACHE_NAMES});});
self.addEventListener('fetch',e=>{const req=e.request;if(!req||!['GET','POST'].includes(req.method))return;const url=new URL(req.url);if(url.origin!==self.location.origin)return;const denied=matchTelemetry(url,self.location.origin);if(denied){e.respondWith(Promise.resolve(syntheticResponse(denied)));return;}if(req.method!=='GET')return;if(req.mode==='navigate')e.respondWith(networkFirst(req));else if(req.destination==='image')e.respondWith(staleWhileRevalidate(req));else if(isStaticAsset(req))e.respondWith(cacheFirst(req));});
}
if(typeof module!=='undefined'&&module.exports)module.exports={VERSION,CACHE_NAMES,TELEMETRY_ROUTES,matchTelemetry,syntheticResponse,isCacheable,isStaticAsset};
