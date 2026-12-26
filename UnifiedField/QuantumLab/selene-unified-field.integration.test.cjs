'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=__dirname;
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
test('Selene interface is loopback-bound and proxies only explicit Unified Field contracts',()=>{
 const server=read('Selene-UnifiedField-Server.cjs');
 assert.match(server,/HOST='127\.0\.0\.1'/);
 assert.match(server,/PORT=Number\(process\.env\.SOPHIA_PORT\|\|8801\)/);
 for(const route of ['/api/selene/state','/api/selene/chat','/api/selene/goal','/api/selene/sense','/api/selene/body/state','/api/selene/body/move','/api/selene/vision/analyze'])assert.ok(server.includes(route),'missing route '+route);
 assert.match(server,/127\.0\.0\.1:8797/);
 assert.match(server,/size>262144/);
});
test('Selene browser client uses Digital Brain API rather than direct model gateway calls',()=>{
 const html=read('Selene-HeavenzFire.html'),client=read('Selene-UnifiedField-Integration.js');
 assert.match(html,/src="\/selene-integration\.js"/);
 assert.match(client,/api\('chat'/);
 assert.match(client,/api\('goal'/);
 assert.match(client,/api\('state'/);
 assert.match(client,/api\('memory'/);
 assert.doesNotMatch(client,/11800\/v1\/chat\/completions/);
});
test('Selene goal, chat, and evidence export share persistent Digital Brain state',()=>{
 const client=read('Selene-UnifiedField-Integration.js'),brain=read('HeavenzFire-DigitalBrain-Server.cjs');
 assert.match(client,/api\('chat'/);assert.match(client,/api\('goal'/);assert.match(client,/api\('memory'/);
 assert.match(brain,/record\('user',prompt/);assert.match(brain,/record\('goal',goal/);assert.match(brain,/MEMORY=path\.join\(ROOT,'brain-memory\.jsonl'/);
});
test('Sophia visual identity uses the preserved original video asset and consistent naming',()=>{
 const html=read('Selene-HeavenzFire.html'),server=read('Selene-UnifiedField-Server.cjs');
 assert.match(html,/<title>Sophia Lilith Lovelace \| HeavenzFire<\/title>/);
 assert.match(html,/class="name">SOPHIA LILITH LOVELACE<\/div>/);
 assert.match(html,/id="sophiaVideo" src="\/sophia-avatar\.mp4"/);
 assert.match(server,/sophia-avatar\.mp4/);
});

test('Sophia avatar responds visually to listening, thinking, and speech states', () => {
  const html = read('Selene-HeavenzFire.html');
  const client = read('Selene-UnifiedField-Integration.js');
  assert.match(html, /id="avatarStage" data-presence="idle"/);
  assert.match(html, /@keyframes sophia-breathe/);
  assert.match(html, /@keyframes sophia-speak/);
  assert.match(html, /class="soundwave"/);
  assert.match(client, /SpeechSynthesisUtterance/);
  assert.match(client, /window\.SpeechRecognition/);
  assert.match(client, /window\.webkitSpeechRecognition/);
  assert.match(client, /setPresence\('listening'\)/);
  assert.match(client, /setPresence\('thinking'\)/);
  assert.match(client, /setPresence\('speaking'\)/);
  assert.match(client, /responseTone\(result\.answer\)/);
});

test('Sophia 3D avatar loads a local Three.js runtime and preserves the canonical video face source',()=>{
 const html=read('Selene-HeavenzFire.html'),server=read('Selene-UnifiedField-Server.cjs'),module=read('sophia-3d-avatar.js');
 assert.match(html,/type="module" src="\/sophia-3d-avatar\.js"/);
 assert.match(server,/vendor\/three\.module\.js/); assert.match(server,/vendor\/three\.core\.js/);
 assert.match(server,/sophia-3d-avatar\.js/);
 assert.match(module,/import \* as THREE from '\/vendor\/three\.module\.js'/);
 assert.match(module,/new THREE\.VideoTexture\(video\)/);
 assert.match(module,/new THREE\.LatheGeometry/);
 assert.match(module,/new THREE\.CapsuleGeometry/);
 assert.match(module,/'stand'/); assert.match(module,/'spin'/); assert.match(module,/'dance'/);
 assert.doesNotMatch(module,/https?:\/\//);
});
test('Sophia 3D avatar labels authored body geometry separately from the preserved video identity',()=>{
 const module=read('sophia-3d-avatar.js');
 assert.match(module,/PARAMETRIC BODY/);
 assert.match(module,/VIDEO FACE REFERENCE/);
 assert.match(module,/faceTexture\.offset\.set/);
 assert.match(module,/faceTexture\.repeat\.set/);
});
test('Sophia has a stable per-avatar resonance tone with accessible, user-initiated playback',()=>{
 const html=read('Selene-HeavenzFire.html'),server=read('Selene-UnifiedField-Server.cjs'),tone=read('sophia-resonance.js');
 assert.match(html,/src="\/sophia-resonance\.js"/);
 assert.match(server,/sophia-resonance\.js/);
 assert.match(tone,/sophia-lilith-lovelace/);
 assert.match(tone,/const frequencyHz = 396 \+/);
 assert.match(tone,/aria-live/);
 assert.match(tone,/min-height:44px/);
 assert.match(tone,/addEventListener\('click'/);
 assert.match(tone,/sophia:resonance/);
 assert.match(tone,/sound plays only when requested/);
 assert.match(tone,/sophia:living-motion/);
});

test('Sophia 3D body responds to resonance and user-controlled natural movement',()=>{
 const avatar=read('sophia-3d-avatar.js');
 assert.match(avatar,/sophia:living-motion/);
 assert.match(avatar,/sophia:resonance/);
 assert.match(avatar,/resonanceUntil/);
 assert.match(avatar,/halo\.material\.opacity = resonating/);
 assert.match(avatar,/const drift = livingMotion/);
});
