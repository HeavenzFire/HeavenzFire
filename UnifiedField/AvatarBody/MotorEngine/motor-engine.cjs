'use strict';

// Azazel Motor Engine v0.1 — deterministic virtual rig controller.
// This module computes intent/pose only. It never drives physical actuators.
const { performance } = require('node:perf_hooks');

const LIMITS = Object.freeze({
  maxGestureSteps: 64, maxDurationMs: 30_000, maxCommandBytes: 16_384,
  maxIkIterations: 32, maxIkError: 0.01, maxLinearSpeed: 1.5,
  maxAngularSpeed: 180, maxJointDegrees: 120, maxFaceUnits: 1,
  maxCommandsPerSecond: 60
});
const LATENCY_BUDGET_MS = Object.freeze({
  commandValidation: 2, gestureDispatch: 4, ikSolve: 8,
  balanceUpdate: 4, stateSnapshot: 2, endToEnd: 16
});
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const finite=(v,name)=>{if(typeof v!=='number'||!Number.isFinite(v))throw new TypeError(name+' must be finite');return v;};
const vec=v=>({x:finite(v.x,'x'),y:finite(v.y,'y'),z:finite(v.z,'z')});
const add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z});
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const scale=(a,s)=>({x:a.x*s,y:a.y*s,z:a.z*s});
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const norm=a=>Math.sqrt(dot(a,a));
const unit=a=>{const n=norm(a);return n>1e-9?scale(a,1/n):{x:0,y:0,z:0};};
const distance=(a,b)=>norm(sub(a,b));
const copy=x=>JSON.parse(JSON.stringify(x));

function createMotorEngine(options={}) {
  const clock=typeof options.now==='function'?options.now:()=>performance.now();
  const events=[]; let sequence=0, commandTimes=[];
  const state={
    schema:'heavenzfire.azazel.motor.v1',mode:'virtual-computation',
    physicalActuationEnabled:false,paused:false,
    root:{x:0,y:0,z:0},gaze:{yaw:0,pitch:0},
    locomotion:{mode:'idle',phase:0,speed:0,stride:0.6},
    face:{units:{},viseme:'sil',jaw:0,gazeWeight:1},
    hands:{left:{},right:{}},joints:{},balance:{stable:true,correction:{x:0,y:0,z:0},margin:0},
    activeGesture:null,revision:0,updatedAt:0
  };
  const fingers=['thumb','index','middle','ring','little'];
  for(const side of ['left','right'])for(const f of fingers)state.hands[side][f]=[0,0,0,0];
  function emit(type,details={}){events.push({sequence:++sequence,at:clock(),type,details:copy(details)});if(events.length>256)events.shift();}
  function snapshot(){return copy(state);}
  function rateLimit(){const now=clock();commandTimes=commandTimes.filter(t=>now-t<1000);if(commandTimes.length>=LIMITS.maxCommandsPerSecond)throw new Error('command_rate_limit');commandTimes.push(now);}
  function commit(type,details={}){state.revision++;state.updatedAt=clock();emit(type,details);return snapshot();}

  // FABRIK position solver: chain is an ordered array of 3D points, root is pinned.
  function solveIK(input){
    if(!input||!Array.isArray(input.chain)||input.chain.length<2||input.chain.length>32)throw new TypeError('chain must contain 2..32 points');
    const points=input.chain.map(vec), target=vec(input.target), root=copy(points[0]);
    const lengths=points.slice(1).map((p,i)=>distance(points[i],p));
    if(lengths.some(n=>n<1e-6))throw new RangeError('zero_length_bone');
    const total=lengths.reduce((a,b)=>a+b,0), error0=distance(root,target);
    let error=error0, iterations=0;
    if(error0>=total){const dir=unit(sub(target,root));for(let i=1;i<points.length;i++)points[i]=add(points[i-1],scale(dir,lengths[i-1]));}
    else{
      while(error>LIMITS.maxIkError&&iterations<LIMITS.maxIkIterations){
        points[points.length-1]=copy(target);
        for(let i=points.length-2;i>=0;i--){const d=unit(sub(points[i],points[i+1]));points[i]=add(points[i+1],scale(d,lengths[i]));}
        points[0]=copy(root);
        for(let i=1;i<points.length;i++){const d=unit(sub(points[i],points[i-1]));points[i]=add(points[i-1],scale(d,lengths[i-1]));}
        error=distance(points[points.length-1],target);iterations++;
      }
    }
    error=distance(points[points.length-1],target);
    return{points,iterations,error,reachable:error<=LIMITS.maxIkError,stretched:error0>=total};
  }

  function setHand(side,pose){
    if(!['left','right'].includes(side)||!pose||typeof pose!=='object')throw new TypeError('invalid hand');
    const next={};
    for(const f of fingers){const a=pose[f]??state.hands[side][f];if(!Array.isArray(a)||a.length!==4)throw new TypeError('each finger requires four joint values: '+f);next[f]=a.map((v)=>clamp(finite(v,'finger joint'),0,1));}
    state.hands[side]=next;return commit('hand.pose',{side});
  }
  function setFace(input){
    if(!input||typeof input!=='object')throw new TypeError('face input required');
    const units={};for(const [name,value] of Object.entries(input.units||{})){if(!/^[A-Z0-9_]{2,32}$/.test(name))throw new TypeError('invalid facial action unit');units[name]=clamp(finite(value,name),0,LIMITS.maxFaceUnits);}
    const viseme=String(input.viseme??state.face.viseme);if(!['sil','PP','FF','TH','DD','kk','CH','SS','nn','RR','aa','E','I','O','U'].includes(viseme))throw new RangeError('unsupported viseme');
    state.face={units,viseme,jaw:clamp(finite(input.jaw??state.face.jaw,'jaw'),0,1),gazeWeight:clamp(finite(input.gazeWeight??state.face.gazeWeight,'gazeWeight'),0,1)};
    return commit('face.expression',{viseme,unitCount:Object.keys(units).length});
  }
  function setGaze(input){const yaw=clamp(finite(input.yaw,'yaw'),-80,80),pitch=clamp(finite(input.pitch,'pitch'),-45,45);state.gaze={yaw,pitch};return commit('gaze.changed',{yaw,pitch});}
  function stepLocomotion(input){
    const mode=String(input.mode||'walk');if(!['idle','walk','run','turn','step'].includes(mode))throw new RangeError('unsupported locomotion mode');
    const speed=clamp(finite(input.speed??0,'speed'),0,LIMITS.maxLinearSpeed);
    const dt=clamp(finite(input.dtMs??16.667,'dtMs'),0,100)/1000;
    const phase=(state.locomotion.phase+(mode==='idle'?0:speed*dt/Math.max(.1,state.locomotion.stride)))%(Math.PI*2);
    state.locomotion={...state.locomotion,mode,phase,speed};
    // Paired leg phase offsets; normalized joint targets, not actuator commands.
    const swing=Math.sin(phase), lift=Math.max(0,Math.cos(phase))*.18;
    state.joints={...state.joints,leftHip:[swing*.35,0,0],rightHip:[-swing*.35,0,0],leftKnee:[lift,0,0],rightKnee:[Math.max(0,-Math.cos(phase))*.18,0,0]};
    return commit('locomotion.step',{mode,speed,phase});
  }
  function updateBalance(input){
    const com=vec(input.com),support=input.supportPolygon;
    if(!Array.isArray(support)||support.length<3||support.length>16)throw new TypeError('supportPolygon requires 3..16 points');
    const pts=support.map(p=>({x:finite(p.x,'support.x'),z:finite(p.z,'support.z')}));
    // Axis-aligned support bounds provide a conservative, deterministic proxy.
    const minX=Math.min(...pts.map(p=>p.x)),maxX=Math.max(...pts.map(p=>p.x));
    const minZ=Math.min(...pts.map(p=>p.z)),maxZ=Math.max(...pts.map(p=>p.z));
    const cx=clamp(com.x,minX,maxX),cz=clamp(com.z,minZ,maxZ);
    const correction={x:clamp(cx-com.x,-.1,.1),y:0,z:clamp(cz-com.z,-.1,.1)};
    const inside=com.x>=minX&&com.x<=maxX&&com.z>=minZ&&com.z<=maxZ;
    const margin=Math.min(com.x-minX,maxX-com.x,com.z-minZ,maxZ-com.z);
    state.balance={stable:inside,correction,margin};
    return commit('balance.updated',{stable:inside,margin});
  }
  const handlers={
    hand:(p)=>setHand(p.side,p.pose),
    face:(p)=>setFace(p),
    gaze:(p)=>setGaze(p),
    locomotion:(p)=>stepLocomotion(p),
    ik:(p)=>{const result=solveIK(p);emit('ik.solved',{iterations:result.iterations,error:result.error,reachable:result.reachable});return result;}
  };
  function validateGesture(g){
    if(!g||typeof g!=='object'||Array.isArray(g)||g.version!=='1.0'||!Array.isArray(g.steps))throw new TypeError('gesture requires version 1.0 and steps');
    if(g.steps.length<1||g.steps.length>LIMITS.maxGestureSteps)throw new RangeError('gesture_step_count_invalid');
    let duration=0;for(const s of g.steps){if(!s||!Object.hasOwn(handlers,s.op))throw new RangeError('gesture_operation_not_allowed');const d=s.durationMs??0;if(!Number.isInteger(d)||d<0)throw new TypeError('durationMs must be a non-negative integer');duration+=d;}
    if(duration>LIMITS.maxDurationMs)throw new RangeError('gesture_duration_exceeded');
    if(Buffer.byteLength(JSON.stringify(g),'utf8')>LIMITS.maxCommandBytes)throw new RangeError('gesture_payload_too_large');
    return true;
  }
  function runGesture(g){
    validateGesture(g);rateLimit();if(state.paused)throw new Error('motor_engine_paused');
    state.activeGesture=String(g.name||'unnamed').slice(0,80);emit('gesture.started',{name:state.activeGesture,steps:g.steps.length});
    const results=[];for(const s of g.steps)results.push(handlers[s.op](s.params||{}));
    state.activeGesture=null;emit('gesture.completed',{name:g.name||'unnamed',steps:results.length});return{ok:true,results,state:snapshot()};
  }
  function command(op,params={}){
    const start=clock();rateLimit();if(state.paused)throw new Error('motor_engine_paused');
    if(!Object.hasOwn(handlers,op))throw new RangeError('operation_not_allowed');
    const result=handlers[op](params);const elapsed=Math.max(0,clock()-start);
    emit('command.timing',{op,elapsedMs:elapsed,budgetMs:LATENCY_BUDGET_MS[op==='ik'?'ikSolve':'gestureDispatch']});
    return{ok:true,result,elapsedMs:elapsed,state:snapshot()};
  }
  function pause(reason='operator_pause'){state.paused=true;emit('motor.paused',{reason:String(reason).slice(0,120)});return snapshot();}
  function resume(){state.paused=false;emit('motor.resumed');return snapshot();}
  function cancel(){state.activeGesture=null;state.locomotion={...state.locomotion,mode:'idle',speed:0};state.joints={};emit('gesture.cancelled');return snapshot();}
  function getEvents(after=0){const n=Number.isInteger(after)&&after>=0?after:0;return events.filter(e=>e.sequence>n).map(copy);}
  function getStatus(){return{...snapshot(),limits:copy(LIMITS),latencyBudgetsMs:copy(LATENCY_BUDGET_MS),eventCount:events.length};}
  const agentApi=Object.freeze({
    status:getStatus,command,runGesture,pause,resume,cancel,
    solveIK,capabilities:()=>({operations:Object.keys(handlers),physicalActuation:false,gestureSchema:'1.0'})
  });
  emit('motor.initialized',{mode:state.mode,physicalActuationEnabled:false});
  return Object.freeze({getState:snapshot,getStatus,getEvents,solveIK,runGesture,command,setHand,setFace,setGaze,stepLocomotion,updateBalance,pause,resume,cancel,agentApi});
}
module.exports={createMotorEngine,LIMITS,LATENCY_BUDGET_MS};
