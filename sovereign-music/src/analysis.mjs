function validate(channels, sampleRate) {
  if (!Array.isArray(channels) || channels.length === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) throw new TypeError('Valid channels and sample rate required');
  const length = channels[0]?.length ?? 0;
  if (!length || channels.some(c => !c || c.length !== length)) throw new TypeError('PCM channels must have equal non-zero lengths');
  for (const channel of channels) for (const value of channel) if (!Number.isFinite(Number(value))) throw new TypeError('PCM samples must be finite');
  return length;
}
export function analyzePcm(channels, sampleRate) {
  const length=validate(channels,sampleRate);
  let sumSquares=0, peak=0, crossings=0;
  for (const channel of channels) {
    let previous=Number(channel[0]);
    for (let i=0;i<length;i++) {
      const x=Number(channel[i]); sumSquares+=x*x; peak=Math.max(peak,Math.abs(x));
      if (i && ((previous <= 0 && x > 0) || (previous >= 0 && x < 0))) crossings++;
      previous=x;
    }
  }
  const count=length*channels.length;
  return Object.freeze({durationSeconds:length/sampleRate,sampleRate,channels:channels.length,frames:length,rms:Math.sqrt(sumSquares/count),peak,zeroCrossingRate:crossings/Math.max(1,channels.length*(length-1))});
}
function monoSample(channels,index) { let sum=0; for (const c of channels) sum+=Number(c[index]); return sum/channels.length; }
export function analyzeSpectrum(channels,sampleRate,{windowSize=1024}={}) {
  const length=validate(channels,sampleRate);
  if (!Number.isInteger(windowSize) || windowSize<64 || (windowSize&(windowSize-1))!==0) throw new RangeError('windowSize must be a power of two >= 64');
  const n=Math.min(windowSize,2**Math.floor(Math.log2(length)));
  if (n<64) throw new RangeError('At least 64 samples are required for spectral analysis');
  const bins=Math.floor(n/2);
  let weighted=0,total=0,low=0,mid=0,high=0;
  for (let k=1;k<=bins;k++) {
    const omega=2*Math.PI*k/n, coeff=2*Math.cos(omega);
    let s0=0,s1=0,s2=0;
    for (let i=0;i<n;i++) {
      const hann=0.5-0.5*Math.cos(2*Math.PI*i/(n-1));
      const sample=monoSample(channels,i)*hann;
      s0=sample+coeff*s1-s2; s2=s1; s1=s0;
    }
    const power=Math.max(0,s1*s1+s2*s2-coeff*s1*s2);
    const frequency=k*sampleRate/n;
    total+=power; weighted+=frequency*power;
    if(frequency<250) low+=power; else if(frequency<4000) mid+=power; else high+=power;
  }
  return Object.freeze({windowSize:n,spectralCentroidHz:total?weighted/total:0,bandPower:Object.freeze({low:low/Math.max(total,Number.EPSILON),mid:mid/Math.max(total,Number.EPSILON),high:high/Math.max(total,Number.EPSILON)})});
}
export function estimateTempo(channels,sampleRate,{minBpm=60,maxBpm=180,confidenceThreshold=0.12}={}) {
  const length=validate(channels,sampleRate);
  if (!(minBpm>0 && maxBpm>minBpm && maxBpm<=300)) throw new RangeError('Invalid BPM range');
  const hop=Math.max(1,Math.round(sampleRate*0.01)), envelope=[];
  for(let start=0;start<length;start+=hop) {
    const end=Math.min(length,start+hop); let energy=0;
    for(let i=start;i<end;i++){const x=monoSample(channels,i);energy+=x*x;}
    envelope.push(Math.sqrt(energy/(end-start)));
  }
  if(envelope.length<100) return Object.freeze({bpm:null,confidence:0});
  const mean=envelope.reduce((a,b)=>a+b,0)/envelope.length;
  const centered=envelope.map(x=>x-mean);
  const variance=centered.reduce((a,b)=>a+b*b,0);
  if(variance<1e-12) return Object.freeze({bpm:null,confidence:0});
  const minLag=Math.max(1,Math.floor(60/(maxBpm*hop/sampleRate*1000)));
  const maxLag=Math.min(envelope.length-2,Math.ceil(60/(minBpm*hop/sampleRate*1000)));
  let bestLag=0,best=-Infinity;
  for(let lag=minLag;lag<=maxLag;lag++){
    let corr=0; for(let i=0;i<centered.length-lag;i++) corr+=centered[i]*centered[i+lag];
    corr/=variance;
    if(corr>best){best=corr;bestLag=lag;}
  }
  const bpm=bestLag?60/(bestLag*hop/sampleRate):null;
  const confidence=Math.max(0,Math.min(1,best));
  return Object.freeze({bpm:confidence>=confidenceThreshold?Math.round(bpm*10)/10:null,confidence:Math.round(confidence*1000)/1000});
}
export function analyzeMusic(channels,sampleRate) {
  return Object.freeze({...analyzePcm(channels,sampleRate),spectrum:analyzeSpectrum(channels,sampleRate),tempo:estimateTempo(channels,sampleRate)});
}
