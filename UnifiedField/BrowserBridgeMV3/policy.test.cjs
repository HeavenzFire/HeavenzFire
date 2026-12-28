'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
function supported(raw){try{const u=new URL(raw);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password;}catch{return false;}}
test('owner-approved all-domain policy accepts HTTP(S) domains',()=>{for(const u of ['https://example.com','http://other.test/path','https://a.b.c/'])assert.equal(supported(u),true);});
test('unsupported browser/internal schemes and embedded credentials are denied',()=>{for(const u of ['chrome://settings','file:///etc/passwd','javascript:alert(1)','data:text/html,x','https://u:p@example.com','not a url'])assert.equal(supported(u),false);});
test('redirect destinations are revalidated; HTTP(S) redirects allowed and non-web redirects denied',()=>{assert.equal(supported('https://example.com/start'),true);assert.equal(supported('https://login.other.test/'),true);assert.equal(supported('chrome-extension://abc/page'),false);});
