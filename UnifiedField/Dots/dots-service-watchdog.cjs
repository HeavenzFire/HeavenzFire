'use strict';

const crypto = require('node:crypto');

const ID = /^[a-z][a-z0-9-]{1,47}$/;
const DEFAULTS = Object.freeze({
  slowProbeMs: 1500,
  queueWarningRatio: 0.8,
  queueWarningDepth: 100,
  errorRateWarning: 0.05
});

function stableDigest(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function createDotsServiceWatchdog(options = {}) {
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const thresholds = { ...DEFAULTS, ...(options.thresholds || {}) };
  const probeTimeoutMs = Number.isInteger(options.probeTimeoutMs) && options.probeTimeoutMs > 0
    ? options.probeTimeoutMs : 5000;
  const services = Array.isArray(options.services) ? options.services : [];
  const core = options.core || null;
  const byId = new Map();

  for (const [name, value] of Object.entries(thresholds)) {
    if (!Number.isFinite(value) || value < 0) throw new TypeError('threshold_invalid:' + name);
  }
  if (thresholds.queueWarningRatio > 1) throw new TypeError('threshold_invalid:queueWarningRatio');

  for (const service of services) {
    if (!service || typeof service.id !== 'string' || !ID.test(service.id) ||
        typeof service.probe !== 'function' || byId.has(service.id)) {
      throw new TypeError('service_definition_invalid');
    }
    const deps = service.dependsOn || [];
    if (!Array.isArray(deps) || deps.some(id => typeof id !== 'string' || !ID.test(id))) {
      throw new TypeError('service_dependencies_invalid:' + service.id);
    }
    byId.set(service.id, Object.freeze({
      id: service.id,
      criticality: service.criticality === 'critical' ? 'critical' : 'standard',
      dependsOn: Object.freeze([...deps]),
      probe: service.probe
    }));
  }
  for (const service of byId.values()) {
    for (const dependency of service.dependsOn) {
      if (!byId.has(dependency)) throw new TypeError('service_dependency_missing:' + service.id + ':' + dependency);
    }
  }

  function dependencyOrder() {
    const visiting = new Set();
    const visited = new Set();
    const ordered = [];
    function visit(id) {
      if (visiting.has(id)) throw new TypeError('service_dependency_cycle:' + id);
      if (visited.has(id)) return;
      visiting.add(id);
      for (const dependency of byId.get(id).dependsOn) visit(dependency);
      visiting.delete(id);
      visited.add(id);
      ordered.push(id);
    }
    for (const id of byId.keys()) visit(id);
    return ordered;
  }
  const order = dependencyOrder();

  async function runProbe(probe) {
    const controller = new AbortController();
    let timer;
    try {
      return await Promise.race([
        Promise.resolve().then(() => probe({ signal: controller.signal })),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            const error = new Error('probe_timeout');
            error.code = 'probe_timeout';
            reject(error);
          }, probeTimeoutMs);
        })
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function pollOnce() {
    const startedAt = now();
    const records = new Map();
    const bottlenecks = [];
    const incidents = [];

    for (const id of order) {
      const service = byId.get(id);
      const blockedBy = service.dependsOn.filter(dep => {
        const state = records.get(dep);
        return !state || state.status === 'down' || state.status === 'unknown';
      });
      if (blockedBy.length) {
        records.set(id, {
          id, status: 'unknown', decision: 0, reason: 'dependency_unavailable',
          blockedBy, criticality: service.criticality, observedAt: now()
        });
        continue;
      }

      const observedAt = now();
      let sample;
      let probeFailure = null;
      try {
        sample = await runProbe(service.probe);
        if (!sample || typeof sample !== 'object' || Array.isArray(sample) || typeof sample.ok !== 'boolean') {
          probeFailure = 'probe_result_invalid';
        }
      } catch (error) {
        probeFailure = error && error.code === 'probe_timeout' ? 'probe_timeout' : 'probe_failed';
      }
      if (probeFailure) {
        records.set(id, {
          id, status: 'unknown', decision: 0, reason: probeFailure,
          blockedBy: [], criticality: service.criticality, observedAt
        });
        bottlenecks.push({ serviceId: id, kind: probeFailure, severity: service.criticality === 'critical' ? 'high' : 'medium' });
        continue;
      }

      const latencyMs = Number.isFinite(sample.latencyMs) && sample.latencyMs >= 0 ? sample.latencyMs : null;
      const active = Number.isFinite(sample.active) && sample.active >= 0 ? sample.active : null;
      const capacity = Number.isFinite(sample.capacity) && sample.capacity > 0 ? sample.capacity : null;
      const queueDepth = Number.isFinite(sample.queueDepth) && sample.queueDepth >= 0 ? sample.queueDepth : null;
      const errorRate = Number.isFinite(sample.errorRate) && sample.errorRate >= 0 ? sample.errorRate : null;
      let status = sample.ok === false ? 'down' : 'healthy';
      const reasons = [];
      if (status === 'down') reasons.push('probe_reported_unhealthy');
      if (latencyMs !== null && latencyMs > thresholds.slowProbeMs) reasons.push('latency_high');
      if (active !== null && capacity !== null && active / capacity >= thresholds.queueWarningRatio) reasons.push('capacity_saturated');
      if (queueDepth !== null && queueDepth >= thresholds.queueWarningDepth) reasons.push('queue_depth_high');
      if (errorRate !== null && errorRate >= thresholds.errorRateWarning) reasons.push('error_rate_high');
      if (reasons.length && status !== 'down') status = 'degraded';

      const decision = status === 'healthy' ? 1 : status === 'down' ? -1 : 0;
      const record = {
        id, status, decision, reason: reasons[0] || 'within_thresholds',
        reasons, blockedBy: [], criticality: service.criticality, observedAt,
        latencyMs, active, capacity, queueDepth, errorRate
      };
      records.set(id, record);

      if (status !== 'healthy') {
        bottlenecks.push({
          serviceId: id,
          kind: status === 'down' ? 'service_unavailable' : reasons[0],
          severity: service.criticality === 'critical' || status === 'down' ? 'high' : 'medium'
        });
      }
      if (status === 'down' || status === 'degraded') {
        incidents.push({
          serviceId: id, status, reasons,
          dependencyChain: service.dependsOn,
          observedAt
        });
      }
    }

    const servicesReport = order.map(id => records.get(id));
    const criticalUnavailable = servicesReport.filter(item =>
      item.criticality === 'critical' && item.status !== 'healthy'
    );
    const systemicRisk = criticalUnavailable.length
      ? 'elevated'
      : servicesReport.some(item => item.status === 'degraded' || item.status === 'unknown')
        ? 'watch'
        : 'nominal';

    const report = {
      schema: 'heavenzfire.dots.service-health.v1',
      observedAt: startedAt,
      finishedAt: now(),
      decision: servicesReport.some(item => item.status === 'down') ? -1
        : servicesReport.some(item => item.status !== 'healthy') ? 0 : 1,
      systemicRisk,
      serviceCount: servicesReport.length,
      healthyCount: servicesReport.filter(item => item.status === 'healthy').length,
      degradedCount: servicesReport.filter(item => item.status === 'degraded').length,
      downCount: servicesReport.filter(item => item.status === 'down').length,
      unknownCount: servicesReport.filter(item => item.status === 'unknown').length,
      services: servicesReport,
      bottlenecks,
      incidents,
      automaticRemediation: false
    };

    if (core && typeof core.createTask === 'function') {
      for (const incident of incidents) {
        const digest = stableDigest({
          serviceId: incident.serviceId,
          status: incident.status,
          reasons: incident.reasons
        });
        try {
          core.createTask({
            title: 'Review service health: ' + incident.serviceId,
            type: 'maintenance',
            idempotencyKey: 'health:' + incident.serviceId + ':' + digest,
            input: {
              schema: 'heavenzfire.dots.health-incident.v1',
              incident,
              systemicRisk,
              requiredApproval: true,
              remediationMode: 'proposal_only'
            }
          });
        } catch (error) {
          if (!error || error.code !== 'record_too_large') throw error;
        }
      }
    }
    return Object.freeze(report);
  }

  return Object.freeze({ pollOnce, serviceIds: Object.freeze([...order]) });
}

module.exports = { createDotsServiceWatchdog };
