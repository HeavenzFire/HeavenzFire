'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createMotorEngine,LIMITS,LATENCY_BUDGET_MS}=require('./motor-engine.cjs');

test('engine is virtual-only and exposes bounded agent API',()=>{
 const m=createMotorEngine();const s=m.getStatus();
 assert.equal(s.physicalActuationEnabled,false);assert.equal(s.mode,'virtual-computation');
 assert.equal(m.agentApi.capabilities().physicalActuation,false);assert.ok(LIMITS.maxGestureSteps>0);
});
test('FABRIK solves reachable 3D target and reports unreachable target honestly',()=>{
 const m=createMotorEngine();
 const r=m.solveIK({chain:[{x:0,y:0,z:0},{x:1,y:0,z:0},{x:2,y:0,z:0}],target:{x:1,y:1,z:0}});
 assert.ok(r.error<.02);assert.equal(r.points.length,3);
 const u=m.solveIK({chain:[{x:0,y:0,z:0},{x:1,y:0,z:0}],target:{x:4,y:0,z:0}});
 assert.equal(u.stretched,true);assert.ok(u.error>0);
});
test('gesture DSL permits only allowlisted deterministic operations',()=>{
 const m=createMotorEngine();
 const r=m.runGesture({version:'1.0',name:'wave-and-smile',steps:[
  {op:'hand',params:{side:'right',pose:{thumb:[0,0,0,0],index:[1,1,1,1],middle:[1,1,1,1],ring:[1,1,1,1],little:[1,1,1,1]}}},
  {op:'face',params:{units:{AU12:1,AU06:.4},viseme:'sil',jaw:0.1}},
  {op:'gaze',params:{yaw:12,pitch:-4}}
 ]});
 assert.equal(r.ok,true);assert.equal(r.state.face.units.AU12,1);assert.equal(r.state.gaze.yaw,12);
 assert.throws(()=>m.runGesture({version:'1.0',steps:[{op:'eval',params:{code:'bad'}}]}),/gesture_operation_not_allowed/);
});
test('gesture bounds reject oversized duration and step count',()=>{
 const m=createMotorEngine();
 assert.throws(()=>m.runGesture({version:'1.0',steps:[{op:'gaze',durationMs:LIMITS.maxDurationMs+1}]}),/gesture_duration_exceeded/);
 assert.throws(()=>m.runGesture({version:'1.0',steps:Array(LIMITS.maxGestureSteps+1).fill({op:'gaze'})}),/gesture_step_count_invalid/);
});
test('hand articulation clamps normalized joint values and rejects malformed fingers',()=>{
 const m=createMotorEngine();
 const p={thumb:[-1,.2,.3,2],index:[0,0,0,0],middle:[0,0,0,0],ring:[0,0,0,0],little:[0,0,0,0]};
 const s=m.setHand('left',p);assert.deepEqual(s.hands.left.thumb,[0,.2,.3,1]);
 assert.throws(()=>m.setHand('left',{thumb:[1]}),/four joint values/);
});
test('locomotion phase advances deterministically and speed is bounded',()=>{
 let now=0;const m=createMotorEngine({now:()=>now});
 const a=m.stepLocomotion({mode:'walk',speed:.8,dtMs:100});
 now+=100;const b=m.stepLocomotion({mode:'walk',speed:.8,dtMs:100});
 assert.notEqual(a.locomotion.phase,b.locomotion.phase);assert.equal(b.locomotion.speed,.8);
 assert.equal(m.stepLocomotion({mode:'run',speed:99}).locomotion.speed,LIMITS.maxLinearSpeed);
});
test('balance detects COM outside support and emits bounded correction',()=>{
 const m=createMotorEngine();
 const s=m.updateBalance({com:{x:2,y:0,z:0},supportPolygon:[{x:-1,z:-1},{x:1,z:-1},{x:1,z:1},{x:-1,z:1}]});
 assert.equal(s.balance.stable,false);assert.equal(s.balance.correction.x,-.1);
});
test('pause, resume and cancel provide deterministic stop semantics',()=>{
 const m=createMotorEngine();m.stepLocomotion({mode:'walk',speed:1});
 const stopped=m.cancel();assert.equal(stopped.locomotion.mode,'idle');assert.equal(stopped.locomotion.speed,0);
 m.pause();assert.throws(()=>m.command('gaze',{yaw:0,pitch:0}),/motor_engine_paused/);
 assert.equal(m.resume().paused,false);
});
test('agent API rejects unknown operations and event cursor is monotonic',()=>{
 const m=createMotorEngine();assert.throws(()=>m.agentApi.command('shell',{cmd:'whoami'}),/operation_not_allowed/);
 m.agentApi.command('gaze',{yaw:1,pitch:1});const ev=m.getEvents();assert.ok(ev.length>=2);
 const cursor=ev[0].sequence;assert.ok(m.getEvents(cursor).every(e=>e.sequence>cursor));
});
test('latency budgets are explicit and non-negative',()=>{
 for(const v of Object.values(LATENCY_BUDGET_MS))assert.ok(v>0);
});
