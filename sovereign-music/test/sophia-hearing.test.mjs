import test from 'node:test';
import assert from 'node:assert/strict';
import { createSophiaHearingBridge } from '../integration/sophia-hearing.mjs';
const report={durationSeconds:10,sampleRate:44100,channels:2,rms:0.2,peak:0.8,zeroCrossingRate:0.1,spectrum:{spectralCentroidHz:1200},tempo:{bpm:120,confidence:0.8}};
test('requires explicit consent before sharing analysis',async()=>{let sent=0;const bridge=createSophiaHearingBridge({publish:async()=>sent++});await assert.rejects(bridge.shareAnalysis(report),/consent/);assert.equal(sent,0);});
test('publishes metadata-only analysis after opt-in',async()=>{let event;const bridge=createSophiaHearingBridge({publish:async e=>{event=e;}});bridge.setConsent(true);const result=await bridge.shareAnalysis(report);assert.equal(event.type,'heavenzfire.music.analysis.v1');assert.equal(result.analysis.tempo.bpm,120);assert.equal('audio' in result,false);});
test('consent can be revoked',async()=>{const bridge=createSophiaHearingBridge({publish:async()=>{}});bridge.setConsent(true);bridge.setConsent(false);await assert.rejects(bridge.shareAnalysis(report),/consent/);});
test('rejects malformed reports',async()=>{const bridge=createSophiaHearingBridge({publish:async()=>{},consent:true});await assert.rejects(bridge.shareAnalysis({}),/valid music analysis/);});
