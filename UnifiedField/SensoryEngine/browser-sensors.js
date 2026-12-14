/* Browser-only opt-in adapters. No upload, recording, or persistence. */
export async function requestCamera({ onStatus = () => {} } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) {
    onStatus({ status: 'unavailable', reason: 'media_devices_unsupported' });
    throw new Error('camera_unavailable');
  }
  onStatus({ status: 'permission_required', device: 'camera' });
  let stream;\n  try { stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15, max: 30 } }, audio: false }); }\n  catch (error) { onStatus({ status: error?.name === 'NotAllowedError' ? 'denied' : 'error', device: 'camera', reason: error?.name || 'capture_failed' }); throw error; }
  onStatus({ status: 'granted', device: 'camera' });
  return {
    stream,
    stop() { for (const track of stream.getTracks()) track.stop(); onStatus({ status: 'revoked', device: 'camera' }); }
  };
}

export async function requestMicrophone({ onStatus = () => {}, fftSize = 2048 } = {}) {
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') {
    onStatus({ status: 'unavailable', reason: 'webaudio_or_media_devices_unsupported' });
    throw new Error('microphone_unavailable');
  }
  onStatus({ status: 'permission_required', device: 'microphone' });
  let stream;\n  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false }, video: false }); }\n  catch (error) { onStatus({ status: error?.name === 'NotAllowedError' ? 'denied' : 'error', device: 'microphone', reason: error?.name || 'capture_failed' }); throw error; }
  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = fftSize;
  source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  onStatus({ status: 'granted', device: 'microphone' });
  return {
    stream,
    analyser,
    readFeatures() {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const x of samples) sum += x * x;
      const rms = Math.sqrt(sum / samples.length);
      return { rms, sampleRateHz: context.sampleRate, windowSamples: samples.length, windowMs: samples.length / context.sampleRate * 1000, capturedAt: new Date().toISOString(), source: 'browser', rawAudioRetained: false };
    },
    async stop() {
      for (const track of stream.getTracks()) track.stop();
      source.disconnect();
      analyser.disconnect();
      await context.close();
      onStatus({ status: 'revoked', device: 'microphone' });
    }
  };
}
