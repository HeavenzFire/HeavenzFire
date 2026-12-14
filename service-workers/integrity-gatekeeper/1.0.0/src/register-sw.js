/* Include only in an application served from an origin you own/control. */
(async function registerHeavenzFireWorker(){
'use strict';
const KEY='hf-integrity-gatekeeper-sw-enabled',SCRIPT='/sw.js',SCOPE='/';
if(!('serviceWorker'in navigator)||localStorage.getItem(KEY)==='false')return;
if(location.protocol!=='https:'&&location.hostname!=='localhost'&&location.hostname!=='127.0.0.1'){console.warn('[HF-SW] HTTPS required');return;}
try{
const registration=await navigator.serviceWorker.register(SCRIPT,{scope:SCOPE,updateViaCache:'none'});
registration.addEventListener('updatefound',()=>{const installing=registration.installing;if(!installing)return;installing.addEventListener('statechange',()=>{if(installing.state==='installed'&&navigator.serviceWorker.controller&&registration.waiting)registration.waiting.postMessage({type:'HF_SKIP_WAITING'});});});
await registration.update();
window.HFServiceWorker={registration,unregister:async()=>{localStorage.setItem(KEY,'false');await registration.unregister();const keys=await caches.keys();await Promise.all(keys.filter(k=>k.startsWith('hf-ig-sw-')).map(k=>caches.delete(k)));},enable:async()=>{localStorage.removeItem(KEY);return navigator.serviceWorker.register(SCRIPT,{scope:SCOPE,updateViaCache:'none'});}};
console.info('[HF-SW] registered:',registration.scope);
}catch(error){console.error('[HF-SW] registration failed:',error);}
})();
