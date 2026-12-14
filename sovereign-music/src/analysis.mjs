export function analyzePcm(channels, sampleRate) {
  if (!Array.isArray(channels) || channels.length === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) throw new TypeError('Valid channels and sample rate required');
  const length = channels[0]?.length ?? 0;
  if (!length || channels.some(c => !c || c.length !== length)) throw new TypeError('PCM channels must have equal non-zero lengths');
  let sumSquares=0, peak=0, crossings=0;
  for (const channel of channels) {
    let previous=Number(channel[0]);
    if (!Number.isFinite(previous)) throw new TypeError('PCM samples must be finite');
    for (let i=0;i<channel.length;i++) {
      const x=Number(channel[i]);
      if (!Number.isFinite(x)) throw new TypeError('PCM samples must be finite');
      sumSquares += x*x; peak=Math.max(peak,Math.abs(x));
      if (i && ((previous <= 0 && x > 0) || (previous >= 0 && x < 0))) crossings++;
      previous=x;
    }
  }
  const count=length*channels.length;
  return Object.freeze({
    durationSeconds: length/sampleRate,
    sampleRate,
    channels: channels.length,
    frames: length,
    rms: Math.sqrt(sumSquares/count),
    peak,
    zeroCrossingRate: crossings/Math.max(1,channels.length*(length-1)),
  });
}
