/**
 * Sophia WebAudio music feature engine.
 * No fetch, sockets, storage, telemetry, or audio persistence.
 * Audio bytes remain in memory and are discarded on stop().
 */
export const NOTE_NAMES = Object.freeze([
  "C","C#","D","D#","E","F","F#","G","G#","A","A#","B"
]);

const MAJOR = [6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88];
const MINOR = [6.33,2.68,3.52,5.38,2.6,3.53,2.54,4.75,3.98,2.69,3.34,3.17];

export function estimateKey(chroma) {
  if (!Array.isArray(chroma) || chroma.length !== 12 ||
      chroma.some(x => !Number.isFinite(x) || x < 0)) {
    throw new TypeError("chroma must contain twelve non-negative finite values");
  }
  const sum = chroma.reduce((a,b) => a+b, 0);
  if (sum <= 0) return { key: null, mode: null, confidence: 0, candidates: [] };
  const norm = chroma.map(x => x / sum);
  const correlate = profile => {
    const pMean = profile.reduce((a,b)=>a+b,0)/12;
    const xMean = norm.reduce((a,b)=>a+b,0)/12;
    let numerator=0, p2=0, x2=0;
    for(let i=0;i<12;i++){
      const p=profile[i]-pMean, x=norm[i]-xMean;
      numerator += p*x; p2 += p*p; x2 += x*x;
    }
    return numerator / Math.sqrt(p2*x2 || 1);
  };
  const candidates=[];
  for(let shift=0;shift<12;shift++){
    for(const [mode,profile] of [["major",MAJOR],["minor",MINOR]]){
      const rotated=profile.map((_,i)=>profile[(i-shift+12)%12]);
      candidates.push({key:NOTE_NAMES[shift],mode,score:correlate(rotated)});
    }
  }
  candidates.sort((a,b)=>b.score-a.score);
  const best=candidates[0], second=candidates[1];
  const confidence=Math.max(0,Math.min(1,(best.score-second.score)/Math.max(.05,Math.abs(best.score))));
  return {
    key: confidence >= .04 ? best.key : null,
    mode: confidence >= .04 ? best.mode : null,
    confidence,
    candidates: candidates.slice(0,3)
  };
}

export function estimateTempoFromOnsets(onsets, minBpm=60, maxBpm=180) {
  if (!Array.isArray(onsets) || onsets.length < 4) {
    return { bpm:null, confidence:0, beatIntervalMs:null };
  }
  const times=onsets.map(x=>typeof x==="number"?x:x.time);
  if(times.some(x=>!Number.isFinite(x))) throw new TypeError("onset times must be finite");
  const sorted=[...times].sort((a,b)=>a-b);
  const intervals=[];
  for(let i=1;i<sorted.length;i++){
    const d=sorted[i]-sorted[i-1];
    if(d>=60000/maxBpm/2 && d<=60000/minBpm*2) intervals.push(d);
  }
  if(!intervals.length) return {bpm:null,confidence:0,beatIntervalMs:null};
  const candidates=[];
  for(let bpm=minBpm;bpm<=maxBpm;bpm++){
    const beat=60000/bpm;
    let error=0;
    for(const d of intervals){
      const ratio=d/beat;
      const nearest=Math.max(1,Math.round(ratio));
      error += Math.min(1,Math.abs(ratio-nearest)/nearest);
    }
    candidates.push({bpm,error:error/intervals.length});
  }
  candidates.sort((a,b)=>a.error-b.error);
  const best=candidates[0], next=candidates[1];
  const confidence=Math.max(0,Math.min(1,1-best.error*3));
  return {bpm:confidence>=.2?best.bpm:null,confidence,beatIntervalMs:60000/best.bpm,
    alternatives:candidates.slice(0,3).map(x=>x.bpm)};
}

export function spectrumFeatures(dbBins, sampleRate, fftSize, previous=null) {
  if(!dbBins || !Number.isFinite(sampleRate) || !Number.isInteger(fftSize)) {
    throw new TypeError("invalid spectrum input");
  }
  const linear=Array.from(dbBins,db=>Number.isFinite(db)?10**(db/20):0);
  let total=0,weighted=0,flux=0;
  const chroma=Array(12).fill(0);
  for(let i=1;i<linear.length;i++){
    const mag=linear[i],hz=i*sampleRate/fftSize;
    total+=mag; weighted+=i*mag;
    if(previous && previous.length===linear.length) flux+=Math.max(0,mag-previous[i]);
    if(hz>=27.5 && hz<=5000){
      const midi=Math.round(69+12*Math.log2(hz/440));
      chroma[(midi%12+12)%12]+=mag;
    }
  }
  return {
    magnitudes:linear,
    centroidHz:total?weighted/total*sampleRate/fftSize:0,
    spectralFlux:flux,
    chroma
  };
}

export class SophiaMusicHearing {
  constructor({fftSize=8192,sampleIntervalMs=50}={}) {
    if(![2048,4096,8192,16384].includes(fftSize)) throw new RangeError("unsupported FFT size");
    if(!Number.isFinite(sampleIntervalMs)||sampleIntervalMs<20||sampleIntervalMs>250) {
      throw new RangeError("sampleIntervalMs must be 20..250");
    }
    this.fftSize=fftSize; this.sampleIntervalMs=sampleIntervalMs;
    this.context=null; this.stream=null; this.source=null; this.analyser=null;
    this.previous=null; this.onsets=[]; this.active=false; this.lastOnset=-Infinity;
  }
  async attach(stream) {
    if(!stream?.getAudioTracks?.().some(t=>t.readyState==="live")) throw new Error("no live audio track");
    await this.stop();
    this.stream=stream; this.context=new AudioContext();
    this.source=this.context.createMediaStreamSource(stream);
    this.analyser=this.context.createAnalyser();
    this.analyser.fftSize=this.fftSize; this.analyser.smoothingTimeConstant=0;
    this.source.connect(this.analyser); // Deliberately NOT connected to destination.
    this.active=true;
    return this.snapshot();
  }
  analyzeFrame(now=performance.now()) {
    if(!this.active) throw new Error("audio engine inactive");
    const db=new Float32Array(this.analyser.frequencyBinCount);
    const wave=new Float32Array(this.fftSize);
    this.analyser.getFloatFrequencyData(db);
    this.analyser.getFloatTimeDomainData(wave);
    const features=spectrumFeatures(db,this.context.sampleRate,this.fftSize,this.previous);
    const rms=Math.sqrt(wave.reduce((s,x)=>s+x*x,0)/wave.length);
    this.previous=features.magnitudes;
    const onset=this.#onset(features.spectralFlux,now);
    if(onset) this.onsets.push(now);
    this.onsets=this.onsets.filter(t=>now-t<=30000);
    return {timestamp:now,rms,centroidHz:features.centroidHz,
      spectralFlux:features.spectralFlux,onset,chroma:features.chroma};
  }
  #onset(flux,now) {
    if(this.previous===null) return false;
    const recent=this.fluxHistory||[];
    recent.push(flux);
    this.fluxHistory=recent.slice(-40);
    if(recent.length<8) return false;
    const mean=recent.reduce((a,b)=>a+b,0)/recent.length;
    const variance=recent.reduce((s,x)=>s+(x-mean)**2,0)/recent.length;
    const hit=flux>mean+1.5*Math.sqrt(variance) && now-this.lastOnset>=180;
    if(hit) this.lastOnset=now;
    return hit;
  }
  musicalSummary(chroma) {
    return {tempo:estimateTempoFromOnsets(this.onsets),tonality:estimateKey(chroma),
      onsetCount:this.onsets.length};
  }
  snapshot() { return {engine:"sophia-webaudio-v1",fftSize:this.fftSize,
    sampleRate:this.context?.sampleRate??null,active:this.active}; }
  async stop() {
    this.active=false;
    try { this.source?.disconnect(); } catch {}
    for(const track of this.stream?.getTracks?.()||[]) track.stop();
    if(this.context && this.context.state!=="closed") await this.context.close();
    this.context=null; this.stream=null; this.source=null; this.analyser=null;
    this.previous=null; this.onsets=[]; this.fluxHistory=[]; this.lastOnset=-Infinity;
  }
}
