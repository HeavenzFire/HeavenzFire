'use strict';

const path = require('node:path');
const { writeJsonAtomic, readJsonState } = require('../QuantumLab/brain-state-store.cjs');

const REGIONS = Object.freeze(['SENSORY', 'ASSOCIATION', 'PLANNING', 'EVALUATION', 'MEMORY', 'LANGUAGE', 'AVATAR', 'HEART']);
const NODE_COUNT = REGIONS.length * 2;
const SCHEMA = 'heavenzfire.agent-neural-state.v1';
const ID_RE = /^[a-z][a-z0-9-]{1,47}$/;

function createAgentNeuralRuntime(options = {}) {
  const registry = options.registry;
  if (!registry || typeof registry.get !== 'function') throw new TypeError('agent_embodiment_registry_required');
  const stateRoot = typeof options.stateRoot === 'string' && options.stateRoot.trim()
    ? path.resolve(options.stateRoot)
    : null;
  const now = typeof options.now === 'function' ? options.now : () => new Date().toISOString();
  const states = new Map();

  function fileFor(agentId) {
    if (!stateRoot) return null;
    if (!ID_RE.test(agentId)) throw new TypeError('agent_id_invalid');
    return path.join(stateRoot, agentId + '.json');
  }
  function initial(agentId) {
    return {
      schema: SCHEMA,
      agentId,
      mode: 'deterministic-recurrent-substrate',
      learnedWeights: false,
      inferenceModel: null,
      tick: 0,
      activations: Array(NODE_COUNT).fill(0),
      lastSignalType: null,
      lastSignalAt: null,
      updatedAt: now()
    };
  }
  function validate(value, agentId) {
    if (!value || value.schema !== SCHEMA || value.agentId !== agentId ||
        !Array.isArray(value.activations) || value.activations.length !== NODE_COUNT ||
        !value.activations.every(x => Number.isFinite(x) && x >= 0 && x <= 1) ||
        !Number.isSafeInteger(value.tick) || value.tick < 0) {
      const error = new Error('agent_neural_state_invalid');
      error.code = 'agent_neural_state_invalid';
      throw error;
    }
    return value;
  }
  function load(agentId) {
    if (!ID_RE.test(agentId) || !registry.get(agentId)) return null;
    if (states.has(agentId)) return states.get(agentId);
    const file = fileFor(agentId);
    let value;
    if (file) {
      try { value = validate(readJsonState(file), agentId); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    if (!value) value = initial(agentId);
    states.set(agentId, value);
    return value;
  }
  function persist(value) {
    const file = fileFor(value.agentId);
    if (file) writeJsonAtomic(file, value);
  }
  function snapshot(agentId) {
    const value = load(agentId);
    return value ? JSON.parse(JSON.stringify(value)) : null;
  }
  function pulse(agentId, signal, signalType = 'sensory') {
    const value = load(agentId);
    if (!value) return null;
    const input = typeof signal === 'string' ? signal : JSON.stringify(signal ?? null);
    if (input.length > 4000) throw new RangeError('agent_neural_signal_too_large');
    const crypto = require('node:crypto');
    const digest = crypto.createHash('sha256').update(agentId + ':' + value.tick + ':' + signalType + ':' + input).digest();
    const prior = value.activations.slice();
    const next = prior.map((activation, index) => {
      const recurrent = prior[(index + NODE_COUNT - 1) % NODE_COUNT] * 0.28 +
        prior[(index + 1) % NODE_COUNT] * 0.16;
      const sensory = digest[index] / 255;
      const bias = 0.08 + ((index * 13) % 17) / 100;
      return Number(Math.max(0, Math.min(1, sensory * 0.52 + recurrent + bias)).toFixed(4));
    });
    value.activations = next;
    value.tick += 1;
    value.lastSignalType = String(signalType).slice(0, 40);
    value.lastSignalAt = now();
    value.updatedAt = value.lastSignalAt;
    persist(value);
    return snapshot(agentId);
  }
  return Object.freeze({
    pulse,
    getState: snapshot,
    describe: () => ({ schema: SCHEMA, nodeCount: NODE_COUNT, regions: REGIONS.slice(), mode: 'deterministic-recurrent-substrate', learnedWeights: false, inferenceModel: null })
  });
}

module.exports = { SCHEMA, REGIONS, NODE_COUNT, createAgentNeuralRuntime };
