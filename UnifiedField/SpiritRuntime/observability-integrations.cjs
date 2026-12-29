'use strict';
function instrumentAdmissionController(controller,telemetry){
 if(!controller||!telemetry)throw TypeError('INSTRUMENTATION_DEPENDENCIES_REQUIRED');
 for(const m of ['tryAcquire','enqueue','next','snapshot'])if(typeof controller[m]!=='function')throw TypeError('ADMISSION_INTERFACE_INVALID');
 return Object.freeze({
  tryAcquire(...args){return telemetry.runSpanSync('admission.tryAcquire',{service:'swarm-admission'},()=>{const r=controller.tryAcquire(...args);telemetry.counter(r.admitted?'swarm_admitted_total':'swarm_shed_total');const s=controller.snapshot();telemetry.gauge('swarm_queue_depth',s.queueDepth);telemetry.gauge('swarm_active',s.active);return r;});},
  enqueue(...args){return telemetry.runSpanSync('admission.enqueue',{service:'swarm-admission'},()=>{const r=controller.enqueue(...args);if(!r.queued)telemetry.counter('swarm_shed_total',1,{reason:r.reason||'rejected'});telemetry.gauge('swarm_queue_depth',controller.snapshot().queueDepth);return r;});},
  next(...args){return telemetry.runSpanSync('admission.next',{service:'swarm-admission'},()=>{const r=controller.next(...args);telemetry.gauge('swarm_queue_depth',controller.snapshot().queueDepth);return r;});},
  snapshot(...args){return controller.snapshot(...args);},
  restore(...args){return typeof controller.restore==='function'?controller.restore(...args):null;}
 });
}
function instrumentQuotaGuard(guard,telemetry){
 if(!guard||typeof guard.record!=='function'||!telemetry)throw TypeError('QUOTA_INTERFACE_INVALID');
 const original=guard.record.bind(guard);
 guard.record=(brain,units=1,now=Date.now())=>telemetry.runSpanSync('inference.quota.record',{service:'spirit-runtime',capability:'inference'},()=>{
  const started=process.hrtime.bigint(),result=original(brain,units,now),elapsed=Number(process.hrtime.bigint()-started)/1e6;
  telemetry.counter(result.allowed?'swarm_inference_admitted_total':'swarm_inference_denied_total',1,{brain});
  const s=guard.snapshot();telemetry.gauge('swarm_inference_quota_used',s.totalInferences);telemetry.gauge('swarm_inference_quota_remaining',s.remaining);telemetry.histogram('swarm_inference_quota_record_ms',elapsed,{brain});return result;
 });
 return guard;
}
function instrumentInferenceLedger(ledger,telemetry){
 if(!ledger||typeof ledger.append!=='function'||!telemetry)throw TypeError('LEDGER_INTERFACE_INVALID');
 const original=ledger.append.bind(ledger);
 ledger.append=receipt=>telemetry.runSpanSync('inference.receipt.append',{service:'spirit-runtime',capability:'inference'},()=>{
  const result=original(receipt);telemetry.counter('swarm_inference_receipts_total');telemetry.record('audit.inference_receipt',{receiptHash:result.receiptHash||receipt.receiptHash});return result;
 });
 return ledger;
}
function createHealthHandler(telemetry){
 if(!telemetry||typeof telemetry.health!=='function')throw TypeError('TELEMETRY_REQUIRED');
 return(_request,response)=>{const body=JSON.stringify(telemetry.health());response.statusCode=200;response.setHeader('content-type','application/json; charset=utf-8');response.setHeader('content-length',Buffer.byteLength(body));response.end(body);};
}
module.exports={instrumentAdmissionController,instrumentQuotaGuard,instrumentInferenceLedger,createHealthHandler};
