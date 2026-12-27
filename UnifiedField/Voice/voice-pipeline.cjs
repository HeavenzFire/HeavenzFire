'use strict';

// Local-only speech pipeline. Audio is transient; adapters never receive network access.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const crypto = require('node:crypto');

const MAX_AUDIO_BYTES = 12 * 1024 * 1024;
const MAX_TEXT_CHARS = 4000;
const WAV_MIME = 'audio/wav';

function isWav(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length >= 44 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WAVE';
}

function makeTempDir(prefix = 'hf-voice-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try { fs.chmodSync(dir, 0o700); } catch { /* Windows ACLs inherit from the user temp directory. */ }
  return dir;
}

function childEnvironment() {
  const allowed = ['PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'LD_LIBRARY_PATH', 'DYLD_LIBRARY_PATH'];
  const env = {};
  for (const key of allowed) if (process.env[key] !== undefined) env[key] = process.env[key];
  return env;
}

function runLocalProcess(binary, args, options = {}) {
  return new Promise((resolve, reject) => {
    if (typeof binary !== 'string' || !binary.trim()) return reject(new Error('local_engine_binary_not_configured'));
    const child = spawn(binary, args, {
      cwd: options.cwd,
      env: childEnvironment(),
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    let stdout = '', stderr = '', settled = false, forcedError = null;
    const maxOutput = options.maxOutputBytes || 1024 * 1024;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (options.signal) options.signal.removeEventListener('abort', abort);
      if (error) reject(error); else resolve(value);
    };
    const abort = () => { forcedError = forcedError || new Error('voice_operation_interrupted'); child.kill(); };
    const timer = setTimeout(() => { forcedError = forcedError || new Error('local_engine_timeout'); child.kill(); }, options.timeoutMs || 120000);
    if (options.signal) {
      if (options.signal.aborted) return abort();
      options.signal.addEventListener('abort', abort, { once: true });
    }
    child.stdin.on('error', error => { forcedError = forcedError || new Error('local_engine_stdin_failed: ' + error.message); child.kill(); });
    child.stdout.on('data', chunk => {
      stdout += chunk.toString('utf8');
      if (Buffer.byteLength(stdout) > maxOutput) { forcedError = forcedError || new Error('local_engine_stdout_limit_exceeded'); child.kill(); }
    });
    child.stderr.on('data', chunk => {
      stderr += chunk.toString('utf8');
      if (Buffer.byteLength(stderr) > maxOutput) { forcedError = forcedError || new Error('local_engine_stderr_limit_exceeded'); child.kill(); }
    });
    child.on('error', error => finish(new Error('local_engine_start_failed: ' + error.message)));
    child.on('close', code => {
      if (forcedError) return finish(forcedError);
      if (code !== 0) return finish(new Error('local_engine_exit_' + code + ': ' + stderr.slice(-1200)));
      finish(null, { stdout, stderr });
    });
    if (options.stdin !== undefined) child.stdin.end(options.stdin);
    else child.stdin.end();
  });
}

function createWhisperCppAdapter(options = {}) {
  const binary = options.binary || process.env.HF_WHISPER_CPP_BIN || '';
  const model = options.model || process.env.HF_WHISPER_MODEL || '';
  const timeoutMs = options.timeoutMs || 180000;
  return {
    kind: 'whisper.cpp',
    get available() { return !!binary && !!model && fs.existsSync(model); },
    async transcribe(audio, context = {}) {
      if (!this.available) throw new Error('local_stt_model_unavailable');
      if (!isWav(audio)) throw new Error('stt_requires_pcm_wav_input');
      const dir = makeTempDir();
      const input = path.join(dir, 'capture.wav');
      const prefix = path.join(dir, 'transcript');
      try {
        fs.writeFileSync(input, audio, { flag: 'wx', mode: 0o600 });
        await runLocalProcess(binary, ['-m', model, '-f', input, '-otxt', '-of', prefix, '-nt'], { cwd: dir, timeoutMs, signal: context.signal });
        const output = prefix + '.txt';
        if (!fs.existsSync(output)) throw new Error('local_stt_output_missing');
        const transcript = fs.readFileSync(output, 'utf8').trim();
        if (!transcript) throw new Error('local_stt_empty_transcript');
        return { text: transcript, engine: 'whisper.cpp' };
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
  };
}

function createPiperAdapter(options = {}) {
  const binary = options.binary || process.env.HF_PIPER_BIN || '';
  const model = options.model || process.env.HF_PIPER_MODEL || '';
  const timeoutMs = options.timeoutMs || 120000;
  return {
    kind: 'piper',
    get available() { return !!binary && !!model && fs.existsSync(model); },
    async synthesize(text, context = {}) {
      if (!this.available) throw new Error('local_tts_model_unavailable');
      const dir = makeTempDir();
      const output = path.join(dir, 'speech.wav');
      try {
        await runLocalProcess(binary, ['--model', model, '--output_file', output], {
          cwd: dir, timeoutMs, signal: context.signal, stdin: text
        });
        if (!fs.existsSync(output)) throw new Error('local_tts_output_missing');
        const audio = fs.readFileSync(output);
        if (!isWav(audio)) throw new Error('local_tts_invalid_wav_output');
        return { audio, mimeType: WAV_MIME, engine: 'piper' };
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
  };
}

function createVoicePipeline(options = {}) {
  const stt = options.stt || null;
  const tts = options.tts || null;
  const maxAudioBytes = options.maxAudioBytes || MAX_AUDIO_BYTES;
  const maxTextChars = options.maxTextChars || MAX_TEXT_CHARS;
  const onSpeechStart = typeof options.onSpeechStart === 'function' ? options.onSpeechStart : () => {};
  const onSpeechEnd = typeof options.onSpeechEnd === 'function' ? options.onSpeechEnd : () => {};
  const onViseme = typeof options.onViseme === 'function' ? options.onViseme : () => {};
  const notify = (fn, value) => { try { fn(value); } catch { /* Renderer hooks must not break audio generation. */ } };
  let activeSpeech = null;

  function status() {
    return {
      mode: 'local_only', audioPersistence: 'disabled_by_default', networkFallback: false,
      stt: { engine: stt && stt.kind || null, available: !!(stt && stt.available !== false) },
      tts: { engine: tts && tts.kind || null, available: !!(tts && tts.available !== false) },
      textFallback: true
    };
  }

  async function transcribe(audio, consent) {
    if (consent !== true) throw new Error('microphone_consent_required');
    if (!Buffer.isBuffer(audio) || audio.length < 44 || audio.length > maxAudioBytes) throw new Error('audio_size_invalid');
    if (!isWav(audio)) throw new Error('audio_format_must_be_pcm_wav');
    if (!stt || stt.available === false) throw new Error('local_stt_model_unavailable');
    const started = performance.now();
    const result = await stt.transcribe(audio, {});
    const text = String(result && result.text || '').trim();
    if (!text || text.length > maxTextChars) throw new Error('transcript_empty_or_too_long');
    return {
      ok: true, transcript: text, requiresUserReview: true, actionAuthorization: 'not_granted',
      engine: result.engine || stt.kind || 'local-stt', localOnly: true,
      timingsMs: { stt: Number((performance.now() - started).toFixed(2)) }
    };
  }

  async function speak(text) {
    const clean = String(text || '').trim();
    if (!clean || clean.length > maxTextChars) throw new Error('speech_text_empty_or_too_long');
    if (!tts || tts.available === false) throw new Error('local_tts_model_unavailable');
    interrupt('superseded_by_new_speech');
    const controller = new AbortController();
    const speechId = crypto.randomUUID();
    let endNotified = false;
    const notifyEnd = (status, extra = {}) => {
      if (endNotified) return;
      endNotified = true;
      notify(onSpeechEnd, { speechId, status, ...extra });
    };
    activeSpeech = { id: speechId, controller, notifyEnd };
    const started = performance.now();
    try {
      const result = await tts.synthesize(clean, { signal: controller.signal, speechId });
      if (controller.signal.aborted) throw new Error('voice_operation_interrupted');
      const audio = result && Buffer.isBuffer(result.audio) ? result.audio : Buffer.from(result && result.audio || []);
      if (!isWav(audio) || audio.length > maxAudioBytes * 4) throw new Error('local_tts_invalid_or_oversized_audio');
      const visemes = Array.isArray(result.visemes) ? result.visemes.filter(v => v && Number.isFinite(v.atMs) && typeof v.viseme === 'string') : [];
      const payload = {
        ok: true, speechId, audio, mimeType: result.mimeType || WAV_MIME,
        engine: result.engine || tts.kind || 'local-tts', localOnly: true,
        timingsMs: { synthesis: Number((performance.now() - started).toFixed(2)) },
        visemes
      };
      notify(onSpeechStart, { speechId, text: clean, durationMs: Number.isFinite(result.durationMs) ? result.durationMs : null, phase: 'audio_ready' });
      for (const mark of visemes) notify(onViseme, { speechId, ...mark });
      return payload;
    } catch (error) {
      notifyEnd(controller.signal.aborted ? 'interrupted' : 'failed');
      throw error;
    }
  }

  function complete(speechId) {
    if (!activeSpeech || activeSpeech.id !== speechId) return { ok: false, completed: false, error: 'speech_id_not_active' };
    const current = activeSpeech;
    activeSpeech = null;
    current.notifyEnd('completed');
    return { ok: true, completed: true, speechId };
  }

  function interrupt(reason = 'user_interrupt') {
    if (!activeSpeech) return { ok: true, interrupted: false };
    const current = activeSpeech;
    activeSpeech = null;
    current.controller.abort(reason);
    current.notifyEnd('interrupted', { reason });
    return { ok: true, interrupted: true, stopPlayback: true, speechId: current.id, reason };
  }

  return { status, transcribe, speak, complete, interrupt };
}

module.exports = {
  MAX_AUDIO_BYTES, MAX_TEXT_CHARS, WAV_MIME, isWav,
  createWhisperCppAdapter, createPiperAdapter, createVoicePipeline
};
