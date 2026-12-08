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

[executed on device: ZDH (a567d953-9237-4af2-8bbd-99f530916ce3)]