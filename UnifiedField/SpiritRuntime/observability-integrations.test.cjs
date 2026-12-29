'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {SwarmObservability}=require('./observability.cjs');
const {instrumentAdmissionController,instrumentQuotaGuard,createHealthHandler}=require('./observability-integrations.cjs');
const {createAdmissionController}=require('../../shared/runtime/admission-controller.cjs');
const {QuotaGuard}=require('./mirror-quota.cjs');

test('admission controller emits admitted, shed and queue gauges',()=>{
 const telemetry=new SwarmObservability(),controller=instrumentAdmissionController(createAdmissionController({maxConcurrent:1,maxQueue:2}),telemetry);
 const a=controller.tryAcquire({service:'api',dot:'d1'});assert.equal(a.admitted,true);
 const b=controller.tryAcquire({service:'api',dot:'d2'});assert.equal(b.admitted,false);
 assert.equal(telemetry.metrics.snapshot().find(x=>x.name==='swarm_admitted_total').value,1);
 assert.equal(telemetry.metrics.snapshot().find(x=>x.name==='swarm_shed_total').value,1);
 a.release();
});
test('quota guard emits exact inference/quota metrics',()=>{
 const telemetry=new SwarmObservability(),quota=instrumentQuotaGuard(new QuotaGuard({budgetUnits:100,initialUsedUnits:0}),telemetry);
 const result=quota.record('GPT',1);
 assert.equal(result.allowed,true);
 assert.equal(telemetry.metrics.snapshot().find(x=>x.name==='swarm_inference_admitted_total').value,1);
 assert.equal(telemetry.metrics.snapshot().find(x=>x.name==='swarm_inference_quota_used').value,1);
});
test('health handler returns the telemetry health report',()=>{
 const telemetry=new SwarmObservability();let body='',status=0,headers={};
 const response={set statusCode(v){status=v;},setHeader(k,v){headers[k]=v;},end(v){body=v;}};
 createHealthHandler(telemetry)({},response);
 assert.equal(status,200);assert.match(headers['content-type'],/application\/json/);assert.equal(JSON.parse(body).status,'ok');
});
