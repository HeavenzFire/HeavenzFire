'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createVoicePipeline, createWhisperCppAdapter, createPiperAdapter, isWav } = require('./voice-pipeline.cjs');

function wav() {
  const b = Buffer.alloc(44);
  b.write('RIFF', 0); b.writeUInt32LE(36, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(0, 40);
  return b;
}

test('WAV validation rejects non-WAV and truncated captures', () => {
  assert.equal(isWav(wav()), true);
  assert.equal(isWav(Buffer.from('not audio')), false);
  assert.equal(isWav(Buffer.alloc(12)), false);
});

test('STT requires explicit per-capture consent and a valid local WAV', async () => {
  let calls = 0;
  const pipeline = createVoicePipeline({ stt: { kind: 'test-stt', async transcribe() { calls++; return { text: 'hello' }; } } });
  await assert.rejects(pipeline.transcribe(wav(), false), /microphone_consent_required/);
  await assert.rejects(pipeline.transcribe(Buffer.from('bad'), true), /audio_size_invalid|audio_format/);
  assert.equal(calls, 0);
  const result = await pipeline.transcribe(wav(), true);
  assert.equal(result.transcript, 'hello');
  assert.equal(result.requiresUserReview, true);
  assert.equal(result.actionAuthorization, 'not_granted');
  assert.equal(result.localOnly, true);
  assert.equal(calls, 1);
});

test('missing STT/TTS fails to text-only mode without cloud fallback', async () => {
  const pipeline = createVoicePipeline();
  assert.equal(pipeline.status().networkFallback, false);
  assert.equal(pipeline.status().textFallback, true);
  await assert.rejects(pipeline.transcribe(wav(), true), /local_stt_model_unavailable/);
  await assert.rejects(pipeline.speak('hello'), /local_tts_model_unavailable/);
});

test('STT transcript is bounded and never grants action authorization', async () => {
  const pipeline = createVoicePipeline({ stt: { async transcribe() { return { text: 'x'.repeat(4001) }; } } });
  await assert.rejects(pipeline.transcribe(wav(), true), /transcript_empty_or_too_long/);
});

test('TTS returns local audio and timing, and exposes viseme hooks', async () => {
  const marks = [], starts = [], ends = [];
  const pipeline = createVoicePipeline({
    tts: { kind: 'test-tts', async synthesize() { return { audio: wav(), durationMs: 500, visemes: [{ atMs: 0, viseme: 'sil' }, { atMs: 120, viseme: 'open' }] }; } },
    onSpeechStart: x => starts.push(x), onSpeechEnd: x => ends.push(x), onViseme: x => marks.push(x)
  });
  const result = await pipeline.speak('hello Sophia');
  assert.equal(result.localOnly, true);
  assert.equal(result.audio.equals(wav()), true);
  assert.equal(result.visemes.length, 2);
  assert.equal(starts.length, 1);
  assert.equal(ends.length, 0);
  assert.equal(marks[1].viseme, 'open');
  assert.equal(pipeline.complete(result.speechId).completed, true);
  assert.equal(ends[0].status, 'completed');
});

test('interrupt cancels active synthesis and emits one terminal lifecycle event', async () => {
  let finish;
  const ends = [];
  const pipeline = createVoicePipeline({ onSpeechEnd: event => ends.push(event), tts: { async synthesize(_text, { signal }) {
    if (_text === 'slow') return await new Promise((resolve, reject) => {
      finish = resolve;
      signal.addEventListener('abort', () => reject(new Error('voice_operation_interrupted')), { once: true });
    });
    return { audio: wav() };
  } } });
  const pending = pipeline.speak('slow');
  await new Promise(resolve => setImmediate(resolve));
  const interrupted = pipeline.interrupt();
  assert.equal(interrupted.interrupted, true);
  assert.equal(interrupted.stopPlayback, true);
  await assert.rejects(pending, /voice_operation_interrupted/);
  assert.equal(ends.length, 1);
  assert.equal(ends[0].status, 'interrupted');
  assert.equal((await pipeline.speak('next')).ok, true);
  assert.equal(typeof finish, 'function');
});

test('a new utterance interrupts the previous synthesis once', async () => {
  const ends = [];
  const pipeline = createVoicePipeline({ onSpeechEnd: event => ends.push(event), tts: { async synthesize(text, { signal }) {
    if (text === 'first') return await new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('voice_operation_interrupted')), { once: true }));
    return { audio: wav() };
  } } });
  const first = pipeline.speak('first');
  await new Promise(resolve => setImmediate(resolve));
  const second = await pipeline.speak('second');
  assert.equal(second.ok, true);
  await assert.rejects(first, /voice_operation_interrupted/);
  assert.equal(ends.length, 1);
  assert.equal(ends[0].status, 'interrupted');
  pipeline.complete(second.speechId);
  assert.equal(ends.length, 2);
  assert.equal(ends[1].status, 'completed');
});

test('Whisper and Piper adapters report unavailable when models are not configured', () => {
  assert.equal(createWhisperCppAdapter({ binary: '', model: '' }).available, false);
  assert.equal(createPiperAdapter({ binary: '', model: '' }).available, false);
});

test('speech text is bounded before invoking TTS', async () => {
  let calls = 0;
  const pipeline = createVoicePipeline({ tts: { async synthesize() { calls++; return { audio: wav() }; } } });
  await assert.rejects(pipeline.speak('x'.repeat(4001)), /speech_text_empty_or_too_long/);
  assert.equal(calls, 0);
});
