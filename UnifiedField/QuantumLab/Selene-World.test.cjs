'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=__dirname;
const html=fs.readFileSync(path.join(root,'Selene-World.html'),'utf8');
const server=fs.readFileSync(path.join(root,'HeavenzFire-DigitalBrain-Server.cjs'),'utf8');
test('3D living world remains present and interactive',()=>{
 assert.match(html,/<canvas id="world"/);
 assert.match(html,/getContext\('webgl'/);
 for(const token of ['The First Tree','The Memory Stone','The Quiet Pool','The Observatory','KeyW','pointerdown'])assert.ok(html.includes(token),token);
});
test('procedural sky has a day-night cycle, sun, moon, and stars',()=>{
 for(const token of ['skyTopNow','skyHorizonNow','sunY','moonY','starField','Math.PI*2/360','skyMode'])assert.ok(html.includes(token),token);
 assert.match(html,/draw\(sphere,transform\(sunX,sunY,sunZ/);
 assert.match(html,/draw\(sphere,transform\(moonX,moonY,moonZ/);
});
test('landscape includes generated rolling terrain, ocean, mountains, and snow',()=>{
 for(const token of ['function terrainHeight','function gridMesh','const land=gridMesh','draw(box,transform(0,-.83','mountainRange','snowCaps'])assert.ok(html.includes(token),token);
});
test('vegetation is rendered as 3D grass blades, trunks, and leafy canopies',()=>{
 for(const token of ['function bladeMesh','grassField','forestTrunks','forestLeaves','leafParts','grassParts'])assert.ok(html.includes(token),token);
});
test('cloud formations drift across the sky',()=>{
 assert.match(html,/const cloudCluster=mergeMesh/);
 assert.match(html,/Math\.sin\(t\*\.02\+i\)/);
});
test('local cognitive interface is explicit opt-in',()=>{
 for(const token of ['id="connectBrain"','id="disconnectBrain"','function localRuntime()','location.port===\'8797\'','addEventListener(\'click\',connectBrain)'])assert.ok(html.includes(token),token);
 assert.match(html,/Connect to the loopback runtime/);
});
test('world observations use the existing bounded local sensing API',()=>{
 assert.match(html,/localApi\('\/api\/sense'/);
 assert.match(html,/source:'selene-living-world'/);
 assert.match(html,/physical sensor or actuator is involved/);
});
test('chat submits bounded text to the existing local cognitive endpoint',()=>{
 assert.match(html,/maxlength="4000"/i);
 assert.match(html,/localApi\('\/api\/chat',\{message\},125000\)/);
 assert.match(html,/textContent=/);
 assert.doesNotMatch(html,/<script\s+src=/i);
});
test('Digital Brain serves Selene from loopback route',()=>{
 assert.match(server,/req\.url==='\/selene'\|\|req\.url==='\/selene\/'/);
 assert.match(server,/path\.join\(ROOT,'Selene-World\.html'\)/);
});
