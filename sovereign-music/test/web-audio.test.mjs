import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeFile } from '../web/audio-analysis.mjs';
test('decodes a user-selected file and closes WebAudio context',async()=>{
 let closed=false;
 class FakeAudioContext {
  async decodeAudioData(){return {numberOfChannels:1,sampleRate:8192,getChannelData:()=>Float32Array.from({length:2048},(_,i)=>Math.sin(2*Math.PI*512*i/8192))};}
  async close(){closed=true;}
 }
 const report=await analyzeFile({name:'tone.wav',size:2048,type:'audio/wav',arrayBuffer:async()=>new ArrayBuffer(8)},{AudioContextClass:FakeAudioContext});
 assert.equal(report.filename,'tone.wav');assert.ok(Math.abs(report.spectrum.spectralCentroidHz-512)<12);assert.equal(closed,true);
});
test('rejects non-file input',async()=>{await assert.rejects(analyzeFile(null),/Select an audio File/);});
