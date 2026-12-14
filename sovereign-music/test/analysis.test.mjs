import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzePcm, analyzeSpectrum, estimateTempo, analyzeMusic } from '../src/analysis.mjs';
test('computes deterministic duration, RMS and peak',()=>{const r=analyzePcm([Float32Array.from([0,1,0,-1])],4);assert.equal(r.durationSeconds,1);assert.equal(r.peak,1);assert.equal(r.rms,Math.SQRT1_2);});
test('rejects malformed PCM',()=>{assert.throws(()=>analyzePcm([],44100));assert.throws(()=>analyzePcm([[1,2],[1]],44100));assert.throws(()=>analyzePcm([[NaN]],44100));});
test('spectral centroid locates a pure tone near its frequency',()=>{const sr=8192,n=2048,f=512;const x=Float32Array.from({length:n},(_,i)=>Math.sin(2*Math.PI*f*i/sr));const s=analyzeSpectrum([x],sr);assert.ok(Math.abs(s.spectralCentroidHz-f)<12,JSON.stringify(s));assert.ok(s.bandPower.mid>0.99);});
test('tempo estimator detects a synthetic 120 BPM pulse train',()=>{const sr=8000,duration=8,n=sr*duration,x=new Float32Array(n);for(let t=0;t<duration;t+=0.5)for(let i=0;i<80;i++)x[Math.round(t*sr)+i]=Math.exp(-i/12);const r=estimateTempo([x],sr);assert.equal(r.bpm,120,JSON.stringify(r));});
test('silence has no asserted tempo',()=>{const r=estimateTempo([new Float32Array(8000)],8000);assert.equal(r.bpm,null);});
test('combined analysis includes spectral and tempo reports',()=>{const x=Float32Array.from({length:8192},(_,i)=>Math.sin(2*Math.PI*440*i/8192));const r=analyzeMusic([x],8192);assert.ok(r.spectrum.spectralCentroidHz>0);assert.ok('bpm' in r.tempo);});
