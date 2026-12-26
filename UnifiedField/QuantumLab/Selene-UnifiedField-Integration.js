'use strict';
const $=id=>document.getElementById(id);
let lastReply='',recognition=null,lastState=null,voiceEnabled=true,activeUtterance=null;
const stage=$('avatarStage');
const presenceLabels={idle:'PRESENT · READY TO LISTEN',listening:'LISTENING · MICROPHONE ACTIVE',thinking:'THINKING · LOCAL COGNITIVE RUNTIME',speaking:'SPEAKING · VOICE OUTPUT ACTIVE',warm:'RESPONDING · SUPPORTIVE TONE',concerned:'RESPONDING · CAREFUL TONE',focused:'RESPONDING · FOCUSED TONE'};
function setPresence(state,detail){if(stage)stage.dataset.presence=state;$('presence').textContent=detail||presenceLabels[state]||presenceLabels.idle;}
const api=async(path,options={})=>{const r=await fetch('/api/selene/'+path,{...options,headers:{'Content-Type':'application/json',...(options.headers||{})}});const data=await r.json().catch(()=>({ok:false,error:'Invalid response'}));if(!r.ok||data.ok===false)throw new Error(data.error||('HTTP '+r.status));return data;};
function log(text){const el=$('log');if(el)el.textContent='['+new Date().toLocaleTimeString()+'] '+text+'\n'+el.textContent;}
function add(text,kind){const el=document.createElement('div');el.className='msg '+kind;el.textContent=text;$('chat').appendChild(el);$('chat').scrollTop=$('chat').scrollHeight;}
function responseTone(text){const s=String(text||'').toLowerCase();if(/\b(sorry|grief|pain|hurt|difficult|afraid|scared|loss|struggling|overwhelmed)\b/.test(s))return 'concerned';if(/\b(thank|love|wonderful|great|glad|proud|welcome|beautiful)\b/.test(s))return 'warm';return 'focused';}
function say(text){if(!voiceEnabled||!('speechSynthesis'in window)||!text)return;try{speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(String(text));activeUtterance=u;u.rate=.96;u.pitch=1.04;u.volume=1;const voices=speechSynthesis.getVoices();const preferred=voices.find(v=>/zira/i.test(v.name))||voices.find(v=>/^en/i.test(v.lang)&&/female|woman/i.test(v.name));if(preferred)u.voice=preferred;u.onstart=()=>{setPresence('speaking');$('voice').textContent='SOPHIA · speaking';};u.onend=()=>{activeUtterance=null;setPresence('idle');$('voice').textContent='Voice ready · waiting for you';};u.onerror=()=>{activeUtterance=null;setPresence('idle');$('voice').textContent='Speech output unavailable';};speechSynthesis.speak(u);}catch(e){log('Speech output: '+e.message);}}
async function refresh(){try{const [state,body,vision]=await Promise.all([api('state'),api('body/state').catch(()=>({ok:false})),api('vision/health').catch(()=>({ok:false}))]);lastState=state;$('status').textContent='● SOPHIA · DIGITAL BRAIN CONNECTED';$('brainStatus').textContent='Digital Brain · online';$('bodyStatus').textContent=body.ok?(body.state.mode+' · seq '+body.state.motion.sequence):'Body service offline';$('memoryStatus').textContent=state.memoryCount+' episodic records';if(!['speaking','listening','thinking'].includes(stage.dataset.presence))setPresence('idle');$('log').textContent='Cognitive runtime: '+state.modules.map(x=>x.name+': '+x.status).join('\n')+'\nAvatar body contract: '+(body.ok?'reachable · '+body.state.mode+' pose runtime':'unavailable')+'\nVision: '+(vision.ok?vision.service||'available':'unavailable');}catch(e){$('status').textContent='● DIGITAL BRAIN DISCONNECTED';$('brainStatus').textContent='Unavailable';$('bodyStatus').textContent='Unknown';$('memoryStatus').textContent='Not reachable';setPresence('idle');}}
async function ask(text){text=String(text||'').trim();if(!text)return;add(text,'you');$('prompt').value='';$('status').textContent='● SOPHIA · THINKING';setPresence('thinking');$('voice').textContent='Processing your message';try{const result=await api('chat',{method:'POST',body:JSON.stringify({message:text})});lastReply=result.answer;add(result.answer,'bot');$('status').textContent='● SOPHIA · RESPONSE READY';const tone=responseTone(result.answer);setPresence(tone);$('voice').textContent='Response prepared · '+tone+' delivery';log('Digital Brain response committed; retrieved episodes: '+result.retrieved);say(result.answer);}catch(e){add('I could not reach the Unified Field cognitive runtime: '+e.message,'bot');$('status').textContent='● INFERENCE UNAVAILABLE';setPresence('concerned','CONNECTION INTERRUPTED · RETRY AVAILABLE');log(e.message);}}
$('send').onclick=()=>ask($('prompt').value);$('prompt').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('send').click();}});
$('speak').onclick=()=>{voiceEnabled=true;if(lastReply)say(lastReply);};
$('stop').onclick=()=>{voiceEnabled=false;if('speechSynthesis'in window)speechSynthesis.cancel();if(recognition)recognition.stop();activeUtterance=null;setPresence('idle');$('voice').textContent='Voice paused · press Read last reply to resume';};
$('listen').onclick=()=>{const SR=window.SpeechRecognition||window.webkitSpeechRecognition;if(!SR){$('voice').textContent='Speech recognition unavailable in this browser';return;}try{if(recognition)recognition.stop();recognition=new SR();recognition.lang='en-US';recognition.continuous=false;recognition.interimResults=true;recognition.onstart=()=>{setPresence('listening');$('voice').textContent='I’m listening';$('status').textContent='● SOPHIA · LISTENING';
api('body/hardware-status',{method:'POST',body:JSON.stringify({microphone:'connected'})}).catch(error=>log('Microphone status unavailable: '+error.message));};recognition.onresult=e=>{const result=e.results[e.results.length-1];$('prompt').value=result[0].transcript;if(result.isFinal){voiceEnabled=true;ask(result[0].transcript);}};recognition.onerror=e=>{$('voice').textContent='Microphone unavailable: '+e.error;setPresence('idle');};recognition.onend=()=>{if(stage.dataset.presence==='listening')setPresence('idle');};
api('body/hardware-status',{method:'POST',body:JSON.stringify({microphone:'not_connected'})}).catch(error=>log('Microphone status update: '+error.message));recognition.start();}catch(e){$('voice').textContent='Microphone could not start: '+e.message;setPresence('idle');}};
$('test').onclick=async()=>{await refresh();};
$('run').onclick=async()=>{const goal=$('work').value.trim();if(!goal)return;try{const r=await api('goal',{method:'POST',body:JSON.stringify({goal})});$('log').textContent='Goal committed to persistent Unified Field state: '+r.goal.goal+'\n'+$('log').textContent;log('Goal ID '+r.goal.id+' created');$('work').value='';}catch(e){log('Goal creation failed: '+e.message);}};
$('export').onclick=async()=>{try{const [state,memory]=await Promise.all([api('state'),api('memory')]);const blob=new Blob([JSON.stringify({schema:'heavenzfire.sophia.evidence.v1',exportedAt:new Date().toISOString(),state,memory},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='sophia-unified-field-evidence.json';a.click();URL.revokeObjectURL(url);}catch(e){log('Evidence export failed: '+e.message);}};
$('run').textContent='Commit persistent goal';$('export').textContent='Export live memory + state';$('work').placeholder='Define a goal Sophia should pursue through the Unified Field…';
let environmentStream=null,environmentTimer=null,environmentBusy=false,environmentEnabled=false;
const environmentVideo=$('environmentCamera'),environmentButton=$('environmentToggle'),environmentStatus=$('environmentStatus');
window.addEventListener('sophia:pose', async event => {
 const mode=String(event.detail?.mode||'stand');
 const yaw=mode==='spin'?30:mode==='dance'?10:0;
 try{
  const result=await api('body/move',{method:'POST',body:JSON.stringify({delta:{x:0,y:0,z:0},turn:{yaw},source:'sophia-avatar-ui:'+mode})});
  if(result.ok){$('bodyStatus').textContent='simulated · seq '+result.state.motion.sequence;log('Avatar Body accepted '+mode+' pose command · simulation only');}
 }catch(error){$('bodyStatus').textContent='Body API unavailable';log('Avatar Body command failed: '+error.message);}
});
async function observeEnvironment(){
 if(!environmentEnabled||environmentBusy||!environmentVideo||environmentVideo.readyState<2)return;
 environmentBusy=true;
 try{
  const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;
  const ctx=canvas.getContext('2d',{alpha:false});ctx.drawImage(environmentVideo,0,0,canvas.width,canvas.height);
  const frame=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.52));if(!frame)throw Error('Could not encode camera frame');
  const response=await fetch('/api/selene/vision/analyze',{method:'POST',headers:{'Content-Type':'image/jpeg'},body:frame});
  const result=await response.json();if(!response.ok||!result.ok)throw Error(result.error||('Vision HTTP '+response.status));
  const center=result.primary_face_center?(' face_center='+JSON.stringify(result.primary_face_center)):'';
  window.dispatchEvent(new CustomEvent('sophia:vision',{detail:result}));
  await api('body/perception',{method:'POST',body:JSON.stringify({sensorId:'sophia.local-webcam',type:'visual',observedAt:new Date().toISOString(),data:{faceCount:result.face_count,personCount:result.person_count,brightness:result.brightness,width:result.width,height:result.height,primaryFaceCenter:result.primary_face_center||null}})}).catch(error=>log('Body perception unavailable: '+error.message));
  const observation='Local camera observation: faces='+result.face_count+', people='+result.person_count+', brightness='+Number(result.brightness||0).toFixed(3)+', frame='+result.width+'x'+result.height+'.'+center+' No identity recognition performed.';
  await api('sense',{method:'POST',body:JSON.stringify({observation,source:'local-webcam-opencv',metrics:{vision:true,scene:'webcam',x:result.primary_face_center?.x||0,y:result.primary_face_center?.y||0}})});
  environmentStatus.textContent='Observing · '+result.face_count+' face(s), '+result.person_count+' person(s) · local only';
  $('status').textContent='● SOPHIA · ENVIRONMENT SENSING';
 }catch(e){environmentStatus.textContent='Sensing paused: '+e.message;log('Environment sensing: '+e.message);}
 finally{environmentBusy=false;}
}
async function startEnvironment(){
 if(!navigator.mediaDevices?.getUserMedia){environmentStatus.textContent='Camera API unavailable in this browser';return;}
 try{
  environmentStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:640},height:{ideal:360}},audio:false});
  await api('body/hardware-status',{method:'POST',body:JSON.stringify({camera:'connected'})}).catch(error=>log('Camera hardware status unavailable: '+error.message));
  environmentVideo.srcObject=environmentStream;await environmentVideo.play();environmentEnabled=true;environmentButton.textContent='Stop environment sensing';environmentStatus.textContent='Camera connected · starting local vision';await observeEnvironment();environmentTimer=setInterval(observeEnvironment,2200);
 }catch(e){environmentStatus.textContent='Camera permission/device unavailable: '+e.message;stopEnvironment();}
}
function stopEnvironment(){
 environmentEnabled=false;if(environmentTimer){clearInterval(environmentTimer);environmentTimer=null;}
 if(environmentStream){environmentStream.getTracks().forEach(t=>t.stop());environmentStream=null;}
 if(environmentVideo)environmentVideo.srcObject=null;
 if(environmentButton)environmentButton.textContent='Enable environment sensing';
 if(environmentStatus)environmentStatus.textContent='Camera off · no new observations';
 api('body/hardware-status',{method:'POST',body:JSON.stringify({camera:'not_connected'})}).catch(error=>log('Camera status update: '+error.message));
}
if(environmentButton)environmentButton.onclick=()=>environmentEnabled?stopEnvironment():startEnvironment();
window.addEventListener('beforeunload',stopEnvironment);
setPresence('idle');refresh();setInterval(refresh,5000);


