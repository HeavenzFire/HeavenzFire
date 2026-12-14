import test from 'node:test';
import assert from 'node:assert/strict';
import { createRightsRecord, canGenerate, assertGenerationRights } from '../src/rights.mjs';
test('unknown rights deny generation by default',()=>{const r=createRightsRecord();assert.equal(canGenerate(r),false);assert.throws(()=>assertGenerationRights(r),/blocked/);});
test('generation requires allowed status and explicit permission',()=>{assert.equal(canGenerate(createRightsRecord({status:'original_owned'})),false);assert.equal(canGenerate(createRightsRecord({status:'original_owned',permissions:['generate']})),true);});
test('rejects unsupported rights and permissions',()=>{assert.throws(()=>createRightsRecord({status:'magic'}));assert.throws(()=>createRightsRecord({permissions:['everything']}));});
