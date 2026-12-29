'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  sha256, validateSuppliedResults, createSignedManifest
} = require('../tools/inference-mesh/supplied-result-consumer.cjs');

const dots = Array.from({length:100}, (_,i) => 'dot-' + String(i+1).padStart(3,'0'));
function readyManifest() {
  const results = [
    {provider:'gemini',model:'Gemini supplied turn',turnRef:'gemini-turn-fixture',sourceType:'supplied-model-turn',output:'test fixture only: Gemini sample',outputSha256:sha256('test fixture only: Gemini sample')},
    {provider:'gpt',model:'GPT supplied turn',turnRef:'gpt-turn-fixture',sourceType:'supplied-model-turn',output:'test fixture only: GPT sample',outputSha256:sha256('test fixture only: GPT sample')}
  ];
  return createSignedManifest({schema:'heavenzfire.supplied-inference.v1',status:'READY',results}).manifest;
}
test('two supplied model turns create exactly two events and 200 assignments',()=>{
  const result=validateSuppliedResults(readyManifest(),dots);
  assert.equal(result.accepted,true);
  assert.equal(result.modelInferenceEvents,2);
  assert.equal(result.events.length,2);
  assert.equal(result.assignments.length,200);
  assert.equal(result.accounting.uniqueSampledDots,100);
  for (const provider of ['gemini','gpt']) assert.equal(result.assignments.filter(x=>x.provider===provider).length,100);
});
test('missing Gemini output fails closed without assignments or events',()=>{
  const m=createSignedManifest({schema:'heavenzfire.supplied-inference.v1',status:'READY',results:[readyManifest().results?.[1]]}).manifest;
  const result=validateSuppliedResults(m,dots);
  assert.equal(result.accepted,false);
  assert.equal(result.assignments.length,0);
  assert.equal(result.events.length,0);
});
test('tampered output hash is rejected',()=>{
  const m=readyManifest(); m.results[0].output+='tampered';
  const result=validateSuppliedResults(m,dots);
  assert.equal(result.accepted,false);
});
test('invalid signature is rejected',()=>{
  const m=readyManifest(); m.results[0].output='changed';
  const result=validateSuppliedResults(m,dots);
  assert.equal(result.accepted,false);
});
test('duplicate or non-100 Dot sample is rejected',()=>{
  const m=readyManifest();
  assert.equal(validateSuppliedResults(m,dots.slice(1)).accepted,false);
  assert.equal(validateSuppliedResults(m,[...dots.slice(0,99),dots[0]]).accepted,false);
});
test('committed pending manifest is not misreported as real inference',()=>{
  const pending={schema:'heavenzfire.supplied-inference.v1',status:'HOLD',results:[]};
  const result=validateSuppliedResults(pending,dots);
  assert.equal(result.accepted,false);
  assert.equal(result.modelInferenceEvents,0);
});
