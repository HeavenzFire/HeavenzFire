'use strict';
const {randomUUID}=require('node:crypto');
const {AsyncLocalStorage}=require('node:async_hooks');
const SECRET_KEY=/(authorization|api[_-]?key|access[_-]?token|refresh[_-]?token|password|passwd|secret|private[_-]?key|credential|cookie|session)/i;
const SECRET_VALUE=/\b(?:Bearer\s+)[A-Za-z0-9._~+/-]+=*|\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,}|AKIA[0-9A-Z]{16})\b/gi;
const DEFAULT_BUCKETS=[1,5,10,25,50,100,250,500,1000];
function redact(v,k='',d=0){if(SECRET_KEY.test(k))return'[REDACTED]';if(typeof v==='string')return v.replace(SECRET_VALUE,'[REDACTED]').slice(0,2048);if(v===null||typeof v!=='object')return v;if(d>=8)return'[TRUNCATED]';if(Array.isArray(v))return v.slice(0,100).map(x=>redact(x,'',d+1));const o={};for(const[a,b]of Object.entries(v).slice(0,100))o[a]=redact(b,a,d+1);return o;}
class MetricsRegistry{
 constructor(){this.series=new Map();}
 key(n,l={}){return n+'|'+Object.keys(l).sort().map(k=>k+'='+String(l[k])).join(',');}
 entry(n,t,l){const k=this.key(n,l);let x=this.series.get(k);if(!x){x={name:n,type:t,labels:{...l},value:0,count:0,sum:0,buckets:{}};this.series.set(k,x);}if(x.type!==t)throw Error('METRIC_TYPE_CONFLICT');return x;}
 inc(n,v=1,l={}){if(!Number.isFinite(v)||v<0)throw TypeError('COUNTER_INCREMENT_INVALID');this.entry(n,'counter',l).value+=v;}
 set(n,v,l={}){if(!Number.isFinite(v))throw TypeError('GAUGE_VALUE_INVALID');this.entry(n,'gauge',l).value=v;}
 observe(n,v,l={},bs=DEFAULT_BUCKETS){if(!Number.isFinite(v)||!Array.isArray(bs))throw TypeError('HISTOGRAM_VALUE_INVALID');const x=this.entry(n,'histogram',l);x.count++;x.sum+=v;for(const b of bs)if(v<=b)x.buckets[b]=(x.buckets[b]||0)+1;}
 snapshot(){return[...this.series.values()].sort((a,b)=>a.name.localeCompare(b.name)||this.key(a.name,a.labels).localeCompare(this.key(b.name,b.labels))).map(x=>({...x,labels:{...x.labels},buckets:{...x.buckets}}));}
 apply(e){const t=e.metricType||e.type,{name,value,labels={},buckets}=e;if(t==='counter')this.inc(name,value,labels);else if(t==='gauge')this.set(name,value,labels);else if(t==='histogram')this.observe(name,value,labels,buckets||DEFAULT_BUCKETS);else throw Error('METRIC_EVENT_TYPE_INVALID');}
}
class SwarmObservability{
 constructor({capacity=2048,sampleEvery=1,service='spirit-runtime',now=()=>Date.now()}={}){if(!Number.isSafeInteger(capacity)||capacity<1||!Number.isSafeInteger(sampleEvery)||sampleEvery<1)throw TypeError('OBSERVABILITY_CONFIG_INVALID');Object.assign(this,{capacity,sampleEvery,service,now});this.events=new Array(capacity);this.cursor=0;this.size=0;this.sequence=0;this.traceSequence=0;this.metrics=new MetricsRegistry();this.context=new AsyncLocalStorage();this.dropped=0;this.sampled=0;}
 push(e){this.events[this.cursor]=Object.freeze(redact(e));this.cursor=(this.cursor+1)%this.capacity;this.size=Math.min(this.capacity,this.size+1);}
 record(type,fields={}, {force=false}={}){const seq=++this.sequence,ctx=this.context.getStore()||{},selected=fields.sampled!==undefined?fields.sampled:(ctx.sampled!==undefined?ctx.sampled:(seq-1)%this.sampleEvery===0);if(!force&&!selected){this.dropped++;return null;}this.sampled++;const e={schemaVersion:1,timestampMs:this.now(),sequence:seq,type,traceId:fields.traceId||ctx.traceId||null,spanId:fields.spanId||ctx.spanId||null,parentSpanId:fields.parentSpanId||ctx.parentSpanId||null,service:fields.service||this.service,dotId:fields.dotId||null,capability:fields.capability||null,...fields};this.push(e);return e;}
 eventsSnapshot(){const s=(this.cursor-this.size+this.capacity)%this.capacity;return Array.from({length:this.size},(_,i)=>this.events[(s+i)%this.capacity]);}
 metric(name,metricType,value,labels={},buckets){const e={metricType,name,value,labels:redact(labels),...(buckets?{buckets}:{})};this.metrics.apply(e);this.record('metric',e);return e;}
 counter(n,v=1,l={}){return this.metric(n,'counter',v,l);}
 gauge(n,v,l={}){return this.metric(n,'gauge',v,l);}
 histogram(n,v,l={},b){return this.metric(n,'histogram',v,l,b);}
 startSpan(name,tags={}){const p=this.context.getStore()||{},sampled=p.traceId?p.sampled:(this.traceSequence++%this.sampleEvery===0),s={traceId:p.traceId||randomUUID().replace(/-/g,''),spanId:randomUUID().replace(/-/g,'').slice(0,16),parentSpanId:p.spanId||null,name,startedAt:this.now(),tags:redact(tags),sampled};this.record('span.start',{...s,...tags,sampled});return s;}
 runSpan(name,tags,fn){const s=this.startSpan(name,tags);return this.context.run(s,async()=>{try{const r=await fn(s),durationMs=Math.max(0,this.now()-s.startedAt);this.histogram('swarm_span_duration_ms',durationMs,{operation:name,outcome:'ok'});this.record('span.end',{...s,durationMs,outcome:'ok',sampled:s.sampled});return r;}catch(e){this.counter('swarm_errors_total',1,{service:this.service,operation:name});const durationMs=Math.max(0,this.now()-s.startedAt);this.histogram('swarm_span_duration_ms',durationMs,{operation:name,outcome:'error'});this.record('span.end',{...s,durationMs,outcome:'error',error:e&&e.name||'Error',sampled:s.sampled});throw e;}});}
 runSpanSync(name,tags,fn){const s=this.startSpan(name,tags);return this.context.run(s,()=>{try{const r=fn(s),durationMs=Math.max(0,this.now()-s.startedAt);this.histogram('swarm_span_duration_ms',durationMs,{operation:name,outcome:'ok'});this.record('span.end',{...s,durationMs,outcome:'ok',sampled:s.sampled});return r;}catch(e){this.counter('swarm_errors_total',1,{service:this.service,operation:name});const durationMs=Math.max(0,this.now()-s.startedAt);this.histogram('swarm_span_duration_ms',durationMs,{operation:name,outcome:'error'});this.record('span.end',{...s,durationMs,outcome:'error',error:e&&e.name||'Error',sampled:s.sampled});throw e;}});}
 correlateReceipt({receiptHash,dotId,capability,outcome='committed'}){if(!receiptHash||typeof receiptHash!=='string')throw TypeError('RECEIPT_HASH_REQUIRED');const c=this.context.getStore()||{},sampled=c.sampled!==false,e=this.record('audit.receipt',{receiptHash,dotId,capability,outcome,traceId:sampled?c.traceId:null,spanId:sampled?c.spanId:null,sampled},{force:true});this.counter('swarm_commits_total',1,{outcome});return e;}
 health(){const m=this.metrics.snapshot(),errors=m.filter(x=>x.name==='swarm_errors_total').reduce((n,x)=>n+x.value,0);return{status:'ok',service:this.service,schemaVersion:1,bufferedEvents:this.size,capacity:this.capacity,sampledEvents:this.sampled,droppedEvents:this.dropped,errors,metricsSeries:m.length};}
 static replay(events){const r=new MetricsRegistry();for(const e of events)if(e.type==='metric')r.apply(e);return r.snapshot();}
}
module.exports={SwarmObservability,MetricsRegistry,redact,DEFAULT_BUCKETS};
