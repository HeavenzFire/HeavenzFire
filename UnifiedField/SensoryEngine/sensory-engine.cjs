'use strict';

const MODALITIES = Object.freeze({
  vision: { unit: 'normalized_feature', targetHz: 30, maxAgeMs: 500 },
  hearing: { unit: 'normalized_feature', targetHz: 50, maxAgeMs: 250 },
  touch: { unit: 'kPa', targetHz: 100, maxAgeMs: 100 },
  temperature: { unit: 'degC', targetHz: 1, maxAgeMs: 5000 },
  proprioception: { unit: 'mixed_SI', targetHz: 100, maxAgeMs: 100 },
  interoception: { unit: 'mixed_SI', targetHz: 1, maxAgeMs: 5000 },
  vestibular: { unit: 'm/s2_and_rad/s', targetHz: 100, maxAgeMs: 100 }
});
const SOURCES = new Set(['hardware', 'browser', 'simulation', 'emulation', 'derived']);
const STATUSES = new Set(['available', 'unavailable', 'permission_required', 'denied', 'revoked', 'error', 'stale']);
const MAX_PAYLOAD_BYTES = 8192;
const MAX_EVENTS = 512;
const MAX_OBSERVATIONS = 512;

function finite(n) { return typeof n === 'number' && Number.isFinite(n); }
function bytes(value) { return Buffer.byteLength(JSON.stringify(value), 'utf8'); }
function clone(value) { return JSON.parse(JSON.stringify(value)); }

function createSensoryEngine(options = {}) {
  const now = typeof options.now === 'function' ? options.now : () => Date.now();
  const monotonic = typeof options.monotonic === 'function' ? options.monotonic : () => Number(process.hrtime.bigint() / 1000000n);
  const events = [];
  const observations = [];
  let sequence = 0;
  const channels = {};
  for (const [name, config] of Object.entries(MODALITIES)) {
    channels[name] = { modality: name, status: 'unavailable', latest: null, targetHz: config.targetHz, maxAgeMs: config.maxAgeMs, observedCount: 0 };
  }
  const permissions = { camera: 'not_requested', microphone: 'not_requested' };

  function emit(type, data) {
    const event = {
      schema: 'heavenzfire.event.v1',
      eventId: 'sensory-' + (++sequence),
      sequence,
      type,
      occurredAt: new Date(now()).toISOString(),
      source: 'azazel.sensory',
      data: clone(data)
    };
    events.push(event);
    if (events.length > MAX_EVENTS) events.shift();
    return event;
  }

  function observe(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'observation_invalid' };
    const { modality, sensorId, value, unit, source = 'emulation', confidence = 1, capturedAt, sampleRateHz, calibration = 'uncalibrated', consent = 'not_applicable' } = input;
    if (!Object.hasOwn(MODALITIES, modality)) return { ok: false, error: 'modality_unsupported' };
    if (typeof sensorId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/.test(sensorId)) return { ok: false, error: 'sensor_id_invalid' };
    if (!SOURCES.has(source)) return { ok: false, error: 'source_invalid' };
    if (!['granted', 'not_applicable', 'denied', 'revoked'].includes(consent)) return { ok: false, error: 'consent_status_invalid' };
    if (consent === 'denied' || consent === 'revoked') return { ok: false, error: 'consent_not_active' };
    if ((source === 'browser' || source === 'hardware') && consent !== 'granted') return { ok: false, error: 'explicit_consent_required' };
    if (source === 'browser') {
      const device = modality === 'vision' ? 'camera' : modality === 'hearing' ? 'microphone' : null;
      if (!device) return { ok: false, error: 'browser_modality_unsupported' };
      if (permissions[device] !== 'granted') return { ok: false, error: 'browser_permission_not_granted' };
    }
    if (!finite(confidence) || confidence < 0 || confidence > 1) return { ok: false, error: 'confidence_out_of_range' };
    if (typeof unit !== 'string' || unit.length < 1 || unit.length > 48) return { ok: false, error: 'unit_required' };
    if (value === undefined || typeof value === 'function') return { ok: false, error: 'value_required' };
    let capturedMs = capturedAt === undefined ? now() : Date.parse(capturedAt);
    if (!Number.isFinite(capturedMs) || capturedMs > now() + 1000 || capturedMs < now() - 86400000) return { ok: false, error: 'captured_at_invalid' };
    if (sampleRateHz !== undefined && (!finite(sampleRateHz) || sampleRateHz <= 0 || sampleRateHz > 192000)) return { ok: false, error: 'sample_rate_invalid' };
    let payload;
    try { payload = { value: clone(value) }; } catch { return { ok: false, error: 'value_not_serializable' }; }
    if (bytes(payload) > MAX_PAYLOAD_BYTES) return { ok: false, error: 'observation_too_large' };
    const processedAt = now();
    const obs = {
      observationId: 'obs-' + (observations.length ? observations[observations.length - 1].sequence + 1 : 1),
      modality, sensorId, value: payload.value, unit, source, confidence,
      capturedAt: new Date(capturedMs).toISOString(),
      processedAt: new Date(processedAt).toISOString(),
      latencyMs: Math.max(0, processedAt - capturedMs),
      monotonicMs: monotonic(),
      sampleRateHz: sampleRateHz ?? null,
      calibration,
      consent,
      freshness: 'fresh'
    };
    channels[modality] = { ...channels[modality], status: 'available', latest: obs, observedCount: channels[modality].observedCount + 1 };
    observations.push({ ...obs, sequence: observations.length + 1 });
    if (observations.length > MAX_OBSERVATIONS) observations.shift();
    emit('sensory.observation', { observationId: obs.observationId, modality, sensorId, source, confidence, unit, latencyMs: obs.latencyMs, freshness: 'fresh' });
    return { ok: true, observation: clone(obs), state: getState() };
  }

  function setChannelStatus(modality, status, reason = '') {
    if (!Object.hasOwn(MODALITIES, modality)) return { ok: false, error: 'modality_unsupported' };
    if (!STATUSES.has(status)) return { ok: false, error: 'status_invalid' };
    if (typeof reason !== 'string' || reason.length > 160) return { ok: false, error: 'reason_invalid' };
    channels[modality].status = status;
    if (status === 'denied' || status === 'revoked') channels[modality].latest = null;
    emit('sensory.channel_status', { modality, status, reason });
    return { ok: true };
  }

  function setPermission(device, status) {
    if (!Object.hasOwn(permissions, device)) return { ok: false, error: 'device_unsupported' };
    if (!['not_requested', 'granted', 'denied', 'revoked'].includes(status)) return { ok: false, error: 'permission_status_invalid' };
    permissions[device] = status;
    if (status === 'denied' || status === 'revoked') {
      const modality = device === 'camera' ? 'vision' : 'hearing';
      channels[modality].latest = null;
      channels[modality].status = status;
      for (let i = observations.length - 1; i >= 0; i--) if (observations[i].modality === modality) observations.splice(i, 1);
    }
    emit('sensory.permission', { device, status });
    return { ok: true };
  }

  function fuse(at = now()) {
    const inputs = [];
    for (const [modality, channel] of Object.entries(channels)) {
      const o = channel.latest;
      if (!o) continue;
      const ageMs = Math.max(0, at - Date.parse(o.capturedAt));
      const stale = ageMs > channel.maxAgeMs;
      channel.status = stale ? 'stale' : 'available';
      if (!stale) inputs.push({ modality, observationId: o.observationId, confidence: o.confidence, ageMs, source: o.source });
    }
    const confidence = inputs.length ? inputs.reduce((s, x) => s + x.confidence, 0) / inputs.length : 0;
    const result = {
      fusedAt: new Date(at).toISOString(),
      availableModalities: inputs.map(x => x.modality),
      unavailableModalities: Object.keys(channels).filter(k => !inputs.some(x => x.modality === k)),
      confidence,
      method: 'freshness-filtered-confidence-summary',
      inputs
    };
    emit('sensory.fusion', { availableModalities: result.availableModalities, confidence });
    return result;
  }

  function getState() {
    return clone({
      schema: 'heavenzfire.azazel.sensory-state.v1',
      mode: 'emulation',
      channels,
      permissions,
      privacy: { rawAudioPersisted: false, rawVideoPersisted: false, rawBiometricPersisted: false, storage: 'in_memory_bounded', networkTransmission: 'none_by_core' },
      physicalActuationEnabled: false
    });
  }
  function getEvents(after = 0) { return clone(events.filter(e => e.sequence > after)); }
  function getObservations(limit = 50) { const count = Math.max(0, Math.min(200, Number.isFinite(limit) ? Math.floor(limit) : 50)); return clone(count === 0 ? [] : observations.slice(-count)); }

  return { observe, setChannelStatus, setPermission, fuse, getState, getEvents, getObservations };
}

module.exports = { createSensoryEngine, MODALITIES, MAX_EVENTS, MAX_OBSERVATIONS };
