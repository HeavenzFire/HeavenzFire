import test from "node:test";
import assert from "node:assert/strict";
import {estimateKey,estimateTempoFromOnsets,spectrumFeatures,SophiaMusicHearing} from "./music-hearing.mjs";

test("silence returns unknown key rather than inventing a tonic",()=>{
  const result=estimateKey(Array(12).fill(0));
  assert.equal(result.key,null); assert.equal(result.confidence,0);
});
test("key estimator rejects malformed chroma",()=>{
  assert.throws(()=>estimateKey([1,2]),/twelve/);
  assert.throws(()=>estimateKey(Array(12).fill(-1)),/non-negative/);
});
test("key estimator identifies a clean C major chroma profile",()=>{
  const profile=[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88];
  const result=estimateKey(profile);
  assert.equal(result.key,"C");
  assert.equal(result.mode,"major");
  assert.ok(result.confidence>.3);
});
test("tempo estimator recovers a stable 120 BPM onset train",()=>{
  const times=Array.from({length:12},(_,i)=>i*500);
  const result=estimateTempoFromOnsets(times);
  assert.equal(result.bpm,120); assert.ok(result.confidence>.9);
});
test("tempo estimator reports insufficient observations",()=>{
  assert.equal(estimateTempoFromOnsets([0,500,1000]).bpm,null);
});
test("spectrum features produce finite centroid, flux and 12-bin chroma",()=>{
  const bins=new Float32Array(1024).fill(-100);
  bins[40]=-5;
  const f=spectrumFeatures(bins,48000,2048);
  assert.equal(f.chroma.length,12);
  assert.ok(Number.isFinite(f.centroidHz));
  assert.equal(f.spectralFlux,0);
});
test("unsupported FFT and invalid sampling interval are rejected",()=>{
  assert.throws(()=>new SophiaMusicHearing({fftSize:1000}),/FFT/);
  assert.throws(()=>new SophiaMusicHearing({sampleIntervalMs:1}),/sampleIntervalMs/);
});
test("inactive engine cannot analyze audio",()=>{
  const engine=new SophiaMusicHearing();
  assert.throws(()=>engine.analyzeFrame(),/inactive/);
});
