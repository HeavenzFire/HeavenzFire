'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {runPreSignGuard}=require('./pre-sign-guard.cjs');
test('pre-sign guard rejects an unresolved expected source head before signing',()=>assert.throws(()=>runPreSignGuard({root:path.resolve(__dirname,'../..'),expectedHead:'not-a-commit',checkoutHead:'a'.repeat(40),macosEvidenceFile:null}),/pre_sign_guard:expected_head_invalid/));
test('pre-sign guard requires exact tested HEAD and macOS evidence',()=>assert.throws(()=>runPreSignGuard({root:path.resolve(__dirname,'../..'),expectedHead:'a'.repeat(40),checkoutHead:'b'.repeat(40),macosEvidenceFile:null}),/pre_sign_guard:checkout_head_changed/));
