import { analyzeMusic } from '../src/analysis.mjs';

export async function analyzeFile(file, { AudioContextClass=globalThis.AudioContext || globalThis.webkitAudioContext } = {}) {
  if (!file || typeof file.arrayBuffer !== 'function') throw new TypeError('Select an audio File first');
  if (!AudioContextClass) throw new Error('WebAudio is unavailable in this browser');
  const context=new AudioContextClass();
  try {
    const buffer=await context.decodeAudioData(await file.arrayBuffer());
    const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i));
    return Object.freeze({ filename:file.name, bytes:file.size, type:file.type, ...analyzeMusic(channels,buffer.sampleRate) });
  } finally { await context.close(); }
}
