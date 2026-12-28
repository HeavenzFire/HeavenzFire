'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createCredentialVerifier, credentialHash, credentialFingerprint } = require('./mcp-credential.cjs');
test('credential verifier validates owner bearer', () => { const token='fixture-owner-bearer-'+'x'.repeat(48); const v=createCredentialVerifier(credentialHash(token),{isHash:true}); assert.equal(v.configured,true); assert.equal(v.verify(token),true); assert.equal(v.verify(token+'wrong'),false); assert.equal(v.fingerprint,credentialFingerprint(token)); });
test('credential verifier rejects malformed hashes and short plaintext credentials', () => { assert.equal(createCredentialVerifier('bad-hash',{isHash:true}).configured,false); assert.equal(createCredentialVerifier('short').configured,false); });
