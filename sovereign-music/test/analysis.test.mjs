import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzePcm } from '../src/analysis.mjs';
test('computes deterministic duration, RMS and peak',()=>{const r=analyzePcm([Float32Array.from([0,1,0,-1])],4);assert.equal(r.durationSeconds,1);assert.equal(r.peak,1);assert.equal(r.rms,Math.SQRT1_2);});
test('rejects malformed PCM',()=>{assert.throws(()=>analyzePcm([],44100));assert.throws(()=>analyzePcm([[1,2],[1]],44100));assert.throws(()=>analyzePcm([[NaN]],44100));});
