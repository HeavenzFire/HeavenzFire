'use strict';
// Regression coverage for loopback audio, chat, and embedding transports.
const test=require('node:test');
const assert=require('node:assert/strict');
const {
 createOllamaEmbeddingsAdapter,createWhisperTranscriptionAdapter,
 createLlamaCppAdapter,createLocalOpenAICompatibleEmbeddingsAdapter
}=require('../InferenceFabric/hybrid-provider-adapters.cjs');
function response(body){return {status:200,ok:true,redirected:false,headers:{get:()=>null},text:async()=>JSON.stringify(body)};}

test('Ollama embeddings use the local /api/embed route without credentials',async()=>{
 let seen;const adapter=createOllamaEmbeddingsAdapter({fetchImpl:async(url,options)=>{seen={url:String(url),options};return response({embeddings:[[0.1,0.2]]});}});
 const result=await adapter({endpoint:'http://127.0.0.1:11434',model:'nomic-embed-text',payload:{input:'hello'}});
 assert.equal(seen.url,'http://127.0.0.1:11434/api/embed');
 assert.equal(seen.options.headers.authorization,undefined);
 assert.deepEqual(JSON.parse(seen.options.body),{model:'nomic-embed-text',input:'hello'});
 assert.deepEqual(result.embeddings,[[0.1,0.2]]);
});

test('Whisper transcription sends multipart audio only to a loopback endpoint',async()=>{
 let seen;const adapter=createWhisperTranscriptionAdapter({fetchImpl:async(url,options)=>{seen={url:String(url),options};return response({text:'transcribed'});}});
 const result=await adapter({endpoint:'http://127.0.0.1:8081',model:'whisper-1',payload:{audio:Buffer.from('fake-wav'),filename:'sample.wav',language:'en'}});
 assert.equal(seen.url,'http://127.0.0.1:8081/v1/audio/transcriptions');
 assert.equal(seen.options.redirect,'manual');
 assert.equal(seen.options.headers,undefined);
 assert.ok(seen.options.body instanceof FormData);
 assert.equal(seen.options.body.get('model'),'whisper-1');
 assert.equal(seen.options.body.get('language'),'en');
 assert.equal(seen.options.body.get('file').name,'sample.wav');
 assert.equal(result.text,'transcribed');
});

test('Whisper rejects missing audio and remote endpoints before network access',async()=>{
 let calls=0;const adapter=createWhisperTranscriptionAdapter({fetchImpl:async()=>{calls++;return response({});}});
 await assert.rejects(adapter({endpoint:'http://127.0.0.1:8081',model:'whisper-1',payload:{}}),/provider_audio_required/);
 await assert.rejects(adapter({endpoint:'https://remote.example',model:'whisper-1',payload:{audio:Buffer.from('x')}}),/whisper_endpoint_must_be_loopback/);
 assert.equal(calls,0);
});

test('llama.cpp chat adapter accepts a root loopback URL and routes to v1 chat completions',async()=>{
 let seen;const adapter=createLlamaCppAdapter({fetchImpl:async(url,options)=>{seen={url:String(url),options};return response({choices:[{message:{content:'ok'}}]});}});
 const result=await adapter({endpoint:'http://127.0.0.1:8080',model:'local-model',payload:{input:'hello'}});
 assert.equal(seen.url,'http://127.0.0.1:8080/v1/chat/completions');
 assert.equal(seen.options.headers.authorization,undefined);
 assert.equal(result.choices[0].message.content,'ok');
});

test('local OpenAI-compatible embeddings route and remote hosts fail closed',async()=>{
 let seen,calls=0;const adapter=createLocalOpenAICompatibleEmbeddingsAdapter({fetchImpl:async(url,options)=>{calls++;seen={url:String(url),options};return response({data:[{embedding:[1,2]}]});}});
 const result=await adapter({endpoint:'http://127.0.0.1:9000',model:'embed-local',payload:{input:['one','two']}});
 assert.equal(seen.url,'http://127.0.0.1:9000/v1/embeddings');
 assert.equal(seen.options.headers.authorization,undefined);
 assert.deepEqual(JSON.parse(seen.options.body),{model:'embed-local',input:['one','two']});
 assert.equal(result.data.length,1);
 await assert.rejects(adapter({endpoint:'https://remote.example',model:'x',payload:{input:'a'}}),/local_embeddings_endpoint_must_be_loopback/);
 assert.equal(calls,1);
});


test('local OpenAI-compatible adapter preserves an existing /v1 base path and accepts bracketed IPv6 loopback',async()=>{
 let seen;
 const adapter=createLlamaCppAdapter({fetchImpl:async(url,options)=>{seen={url:String(url),options};return response({choices:[{message:{content:'ok'}}]});}});
 const result=await adapter({endpoint:'http://[::1]:8080/v1/',model:'local-model',payload:{input:'hello'}});
 assert.equal(seen.url,'http://[::1]:8080/v1/chat/completions');
 assert.equal(result.choices[0].message.content,'ok');
});
