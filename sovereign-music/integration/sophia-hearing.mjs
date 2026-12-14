const EVENT_TYPE='heavenzfire.music.analysis.v1';
export function createSophiaHearingBridge({publish,consent=false}={}) {
  if(typeof publish!=='function') throw new TypeError('A Sophia event publisher is required');
  let enabled=consent===true;
  return Object.freeze({
    setConsent(value){enabled=value===true;return enabled;},
    getConsent(){return enabled;},
    async shareAnalysis(report,{source='user-selected-file'}={}) {
      if(!enabled) throw new Error('Sophia hearing integration requires explicit user consent');
      if(!report || !Number.isFinite(report.durationSeconds) || !Number.isFinite(report.sampleRate)) throw new TypeError('A valid music analysis report is required');
      const event=Object.freeze({type:EVENT_TYPE,version:1,source,createdAt:new Date().toISOString(),analysis:{
        durationSeconds:report.durationSeconds,sampleRate:report.sampleRate,channels:report.channels,
        rms:report.rms,peak:report.peak,zeroCrossingRate:report.zeroCrossingRate,
        spectrum:report.spectrum??null,tempo:report.tempo??null
      }});
      await publish(event);
      return event;
    }
  });
}
