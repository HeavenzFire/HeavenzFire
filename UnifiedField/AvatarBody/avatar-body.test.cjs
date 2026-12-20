'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createAvatarBody,MAX_STEP}=require('./avatar-body.cjs');
const {validateBodyStatePayload,MAX_BODY_STATE_BYTES}=require('./azazel-body-state-bridge.cjs');

function validBodyState(){return{
 schemaVersion:'1.0.0',agentId:'agent-demo',embodimentId:'body-demo',modelVersion:'azazel-body-v1',timestamp:'2026-12-19T12:00:00Z',
 posture:{poseId:'neutral-standing',activityLevel:.25},
 physiology:[{field:'heart_rate',value:72,unit:'beats/min',sourceKind:'observed',sourceRef:'local-observation:demo-001',modelId:'sensor-adapter-v1',timestamp:'2026-12-19T12:00:00Z',uncertainty:{kind:'interval',lower:68,upper:76},validationState:'unvalidated'}],
 governance:{purpose:'local demonstration',consentScope:'demo-only',accessClass:'public-demo',retentionClass:'ephemeral',auditEventRef:'local-audit:demo-001'}
};}

test('starts simulated and does not claim connected hardware',()=>{const b=createAvatarBody(),s=b.getState();assert.equal(s.mode,'simulated');assert.equal(s.hardware.camera,'not_connected');assert.equal(s.safety.physicalActuationEnabled,false);});
test('records structured perception and event',()=>{const b=createAvatarBody(),r=b.observe({sensorId:'camera.front',type:'visual',data:{objects:[{label:'chair',confidence:.91}]}});assert.equal(r.ok,true);assert.equal(b.getState().perception.observationCount,1);assert.equal(b.getEvents().at(-1).type,'perception.observed');});
test('rejects invalid modality and oversized payload',()=>{const b=createAvatarBody();assert.equal(b.observe({sensorId:'bad sensor',type:'visual',data:{}}).error,'sensorId_invalid');assert.equal(b.observe({sensorId:'cam1',type:'thermal',data:{}}).error,'sensor_type_unsupported');assert.equal(b.observe({sensorId:'cam1',type:'visual',data:{blob:'x'.repeat(9000)}}).error,'observation_data_too_large');});
test('moves virtual pose and rotates deterministically',()=>{const b=createAvatarBody(),r=b.move({delta:{x:.2,y:.1,z:-.2},turn:{yaw:15},source:'test'});assert.equal(r.ok,true);assert.deepEqual(r.state.pose.position,{x:.2,y:.1,z:-.2});assert.equal(r.state.pose.orientation.yaw,15);assert.equal(r.physicalActuation,false);});
test('rejects oversized, non-finite and out-of-bounds moves without mutation',()=>{const b=createAvatarBody();assert.equal(b.move({delta:{x:MAX_STEP+.01}}).error,'movement_step_exceeds_limit');assert.equal(b.move({delta:{x:Infinity}}).error,'delta_x_must_be_finite');for(let i=0;i<20;i++)b.move({delta:{y:.25}});const before=b.getState();assert.equal(b.move({delta:{y:.25}}).error,'movement_out_of_bounds');assert.deepEqual(b.getState().pose.position,before.pose.position);});
test('event history is bounded and cursors advance',()=>{const b=createAvatarBody();for(let i=0;i<300;i++)b.observe({sensorId:'env',type:'environment',data:{tick:i}});const e=b.getEvents();assert.equal(e.length,256);assert.ok(e.every((v,i)=>i===0||v.sequence>e[i-1].sequence));const c=e[10].sequence;assert.ok(b.getEvents(c).every(v=>v.sequence>c));});
test('hardware status accepts only explicit known states',()=>{const b=createAvatarBody();assert.equal(b.setHardwareStatus({camera:'connected'}).ok,true);assert.equal(b.getState().hardware.camera,'connected');assert.equal(b.setHardwareStatus({actuators:'all-powerful'}).error,'hardware_status_invalid');});

test('Avatar Body bridge accepts schema-valid body-state JSON',()=>{const result=validateBodyStatePayload(Buffer.from(JSON.stringify(validBodyState())));assert.equal(result.ok,true);assert.equal(result.state.embodimentId,'body-demo');});
test('Avatar Body bridge rejects unknown fields and duplicate keys',()=>{const invalid=validBodyState();invalid.unreviewedTelemetry=true;assert.equal(validateBodyStatePayload(Buffer.from(JSON.stringify(invalid))).ok,false);assert.equal(validateBodyStatePayload(Buffer.from('{"schemaVersion":"1.0.0","schemaVersion":"1.0.0"}')).ok,false);});
test('Avatar Body bridge rejects reversed intervals and oversized payloads',()=>{const invalid=validBodyState();invalid.physiology[0].uncertainty={kind:'interval',lower:90,upper:80};assert.equal(validateBodyStatePayload(Buffer.from(JSON.stringify(invalid))).ok,false);assert.equal(validateBodyStatePayload(Buffer.alloc(MAX_BODY_STATE_BYTES+1)).statusCode,413);});
