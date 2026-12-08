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
 assert.match(server,/PORT=8801/);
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
test('Sophia visual identity uses a photographic portrait asset and consistent naming',()=>{
 const html=read('Selene-HeavenzFire.html'),server=read('Selene-UnifiedField-Server.cjs');
 assert.match(html,/<title>SOPHIA \| HeavenzFire<\/title>/);
 assert.match(html,/class="name">SOPHIA<\/div>/);
 assert.match(html,/src="\/sophia-portrait\.webp"/);
 assert.match(server,/sophia-portrait\.webp/);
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
