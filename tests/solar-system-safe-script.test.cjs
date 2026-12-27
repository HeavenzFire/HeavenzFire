'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const script = fs.readFileSync(path.join(__dirname, '..', 'blender_solar_system_safe.py'), 'utf8');

test('solar build is additive and never deletes existing scene objects', () => {
  assert.match(script, /HF_SolarSystem_Collection/);
  assert.match(script, /HF_SolarSystem_Scene/);
  assert.match(script, /MIN_FREE_RAM_BYTES = 2 \* 1024\*\*3/);
  assert.match(script, /free_ram is None or free_ram < MIN_FREE_RAM_BYTES/);
  assert.doesNotMatch(script, /bpy\.ops\.object\.delete|bpy\.data\.objects\.remove|bpy\.data\.collections\.remove/);
});

test('solar flythrough camera and timeline are isolated from the bedroom scene', () => {
  assert.match(script, /solar_scene\.camera = solar_camera/);
  assert.match(script, /main_scene\.camera != original_camera/);
  assert.match(script, /main_scene\.frame_start != original_frame_start/);
  assert.match(script, /main_scene\.render\.engine != original_engine/);
  assert.match(script, /bpy\.context\.mode != 'OBJECT'/);
  assert.match(script, /original_selected = list\(bpy\.context\.selected_objects\)/);
  assert.match(script, /bpy\.context\.view_layer\.objects\.active = original_active/);
  assert.doesNotMatch(script, /bpy\.context\.scene\.camera\s*=/);
});

test('solar object acceptance counts are asserted before saving', () => {
  assert.match(script, /"objects": 756/);
  assert.match(script, /"planets": 8/);
  assert.match(script, /"moons": 10/);
  assert.match(script, /"ships": 6/);
  assert.match(script, /"asteroids": 220/);
  assert.match(script, /"stars": 500/);
  assert.match(script, /"cameras": 1/);
  assert.match(script, /if measured != expected/);
});

test('solar output uses a copy and never overwrites an existing deliverable', () => {
  assert.match(script, /OUTPUT_DIR = r"D:\\HeavenzFire\\Assets\\SolarSystem"/);
  assert.match(script, /if os\.path\.exists\(target\)/);
  assert.match(script, /bpy\.ops\.wm\.save_as_mainfile\(filepath=target, copy=True, check_existing=False\)/);
});
