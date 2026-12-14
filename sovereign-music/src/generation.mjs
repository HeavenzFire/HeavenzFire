import { assertGenerationRights } from './rights.mjs';

export class LocalMusicAdapter {
  constructor({ endpoint='http://127.0.0.1:8766', fetchImpl=globalThis.fetch } = {}) {
    const url=new URL(endpoint);
    if (url.protocol !== 'http:' || !['127.0.0.1','localhost','[::1]'].includes(url.hostname)) throw new Error('Only an explicit loopback HTTP endpoint is allowed');
    this.endpoint=url.origin; this.fetchImpl=fetchImpl;
  }
  async generate({ prompt, rights, durationSeconds=30, seed, model }) {
    assertGenerationRights(rights);
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length>2000) throw new TypeError('Prompt must be 1-2000 characters');
    if (!Number.isFinite(durationSeconds) || durationSeconds<1 || durationSeconds>300) throw new RangeError('Duration must be 1-300 seconds');
    const response=await this.fetchImpl(this.endpoint+'/v1/generate',{
      method:'POST', headers:{'content-type':'application/json'},
      body:JSON.stringify({prompt:prompt.trim(),durationSeconds,seed,model,rightsStatus:rights.status}),
      signal:AbortSignal.timeout(120000),
    });
    if (!response.ok) throw new Error('Local generation service returned HTTP '+response.status);
    const result=await response.json();
    if (!result || typeof result !== 'object' || (!result.jobId && !result.outputPath)) throw new Error('Invalid local generation response');
    return result;
  }
}
