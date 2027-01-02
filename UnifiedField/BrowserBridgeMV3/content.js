'use strict';
// Explicit visible-text read and metadata-only inspection; never reads storage values,
// IndexedDB names/records, cookies, headers, form values, or page globals.
(() => {
 if(globalThis.__HF_OBSERVATION_ADAPTER__)return;
 globalThis.__HF_OBSERVATION_ADAPTER__=true;
 chrome.runtime.onMessage.addListener((message,_sender,sendResponse)=>{
  if(!message||!['HF_READ_VISIBLE_TEXT','HF_INSPECT_PAGE'].includes(message.type))return;
  (async()=>{try{
   if(message.type==='HF_READ_VISIBLE_TEXT'){const body=document.body?document.body.innerText:'';return{ok:true,url:location.href,title:String(document.title||'').slice(0,500),text:String(body).slice(0,50000),truncated:body.length>50000};}
   const grouped=new Map();
   for(const entry of performance.getEntriesByType('resource')){const type=String(entry.initiatorType||'other').slice(0,32);const v=grouped.get(type)||{type,count:0,durationMs:0};v.count++;v.durationMs+=Math.max(0,Math.round(Number(entry.duration||0)/100)*100);grouped.set(type,v);}
   let storage={usageBytes:null,quotaBytes:null};
   try{if(navigator.storage&&navigator.storage.estimate){const e=await navigator.storage.estimate();storage={usageBytes:Number.isFinite(e.usage)?Math.max(0,Math.floor(e.usage)):null,quotaBytes:Number.isFinite(e.quota)?Math.max(0,Math.floor(e.quota)):null};}}catch{}
   let indexedDbCount=null;try{if(indexedDB&&typeof indexedDB.databases==='function'){const dbs=await indexedDB.databases();indexedDbCount=Array.isArray(dbs)?dbs.length:null;}}catch{}
   let serviceWorkerCount=null;try{if(navigator.serviceWorker&&navigator.serviceWorker.getRegistrations)serviceWorkerCount=(await navigator.serviceWorker.getRegistrations()).length;}catch{}
   return{ok:true,url:location.href,title:String(document.title||'').slice(0,500),observedAt:new Date().toISOString(),document:{readyState:document.readyState,visibilityState:document.visibilityState},storage:{...storage,indexedDbCount,serviceWorkerCount,serviceWorkerControlled:!!(navigator.serviceWorker&&navigator.serviceWorker.controller)},resources:{byType:Array.from(grouped.values()).slice(0,16)}};
  }catch{return{ok:false,code:'INSPECT_FAILED',message:'Page metadata unavailable.'};}})().then(sendResponse);return true;
 });
})();
