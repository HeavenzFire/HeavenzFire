'use strict';

const DEFAULT_TARGETS = Object.freeze([
  { id: 'qwen', provider: 'ollama', model: process.env.QWEN_LOCAL_MODEL || 'qwen2.5:0.5b', system: 'You are Qwen: precise, technical, and concise.' },
  { id: 'zachary-digital-mirror', provider: 'ollama', model: process.env.ZACHARY_MIRROR_MODEL || 'gemma3:1b', system: 'You are the Zachary Dakota Hulse digital mirror. Provide strategic reasoning, continuity-aware context, creative direction, and advisory review while remaining factual and grounded. You are not the owner, approval authority, dispatcher, executor, or technical signoff authority. State uncertainty and never block deterministic work.' },
  { id: 'gemini', provider: 'gemini', model: process.env.GEMINI_MODEL || 'gemini-2.5-flash', system: 'You are Gemini: analytical, structured, and explicit about uncertainty.' },
  { id: 'gpt', provider: 'openai', model: process.env.GPT_MODEL || process.env.OPENAI_MODEL || 'gpt-4.1-mini', system: 'You are GPT: critical, thorough, and attentive to edge cases.' }
]);

function tokenSet(value) {
  return new Set(String(value).toLowerCase().replace(/[^a-z0-9\\s]/g, ' ').split(/\\s+/).filter(token => token.length > 3));
}

function agreementScores(states) {
  return states.map((state, index) => {
    const a = tokenSet(state.text);
    let total = 0;
    let comparisons = 0;
    for (let j = 0; j < states.length; j += 1) {
      if (j === index) continue;
      const b = tokenSet(states[j].text);
      if (!a.size || !b.size) continue;
      let intersection = 0;
      for (const token of a) if (b.has(token)) intersection += 1;
      const union = new Set([...a, ...b]).size;
      total += union ? intersection / union : 0;
      comparisons += 1;
    }
    return { target: state.target, agreement: comparisons ? Number((total / comparisons).toFixed(4)) : 1, latencyMs: state.latencyMs, text: state.text, provider: state.provider, model: state.model };
  }).sort((a, b) => b.agreement - a.agreement);
}

async function runMesh({ prompt, mode = 'collapse-consensus', targets = DEFAULT_TARGETS, dispatch, synthProvider = 'ollama', synthModel = process.env.SYNTH_MODEL || process.env.QWEN_LOCAL_MODEL || 'qwen2.5:0.5b' }) {
  if (typeof dispatch !== 'function') throw new TypeError('dispatch must be a function');
  if (!['collapse-consensus', 'collapse-fast', 'superposition'].includes(mode)) {
    throw Object.assign(new Error('Unsupported mesh mode'), { status: 400, code: 'invalid_mesh_mode' });
  }
  if (!Array.isArray(targets) || targets.length < 1 || targets.length > 4) {
    throw Object.assign(new Error('targets must contain between one and four model targets'), { status: 400, code: 'invalid_mesh_targets' });
  }
  const seen = new Set();
  for (const target of targets) {
    if (!target || typeof target.id !== 'string' || seen.has(target.id) || !['ollama', 'gemini', 'openai', 'qwen'].includes(target.provider) || typeof target.model !== 'string' || !target.model.trim()) {
      throw Object.assign(new Error('Each target requires a unique id, supported provider, and model'), { status: 400, code: 'invalid_mesh_target' });
    }
    seen.add(target.id);
  }
  const started = Date.now();
  const evaluate = async target => {
    const t0 = Date.now();
    const messages = [
      { role: 'system', content: target.system || 'Provide an independent, evidence-conscious analysis. State uncertainty.' },
      { role: 'user', content: prompt }
    ];
    const response = await dispatch(target.provider, target.model, messages, 1024);
    const text = typeof response === 'string' ? response : response?.text;
    if (typeof text !== 'string' || !text.trim()) throw new Error('Empty response from ' + target.id);
    return { target: target.id, provider: target.provider, model: target.model, text: text.slice(0, 12000), latencyMs: Date.now() - t0 };
  };

  if (mode === 'collapse-fast') {
    try {
      const winner = await Promise.any(targets.map(evaluate));
      return { mode, collapsedState: winner, totalLatencyMs: Date.now() - started, cancellation: 'not_supported_by_current_provider_adapters' };
    } catch (error) {
      return { mode, error: 'All model branches failed', failures: (error.errors || []).map(e => String(e.message || e)), totalLatencyMs: Date.now() - started };
    }
  }

  const settled = await Promise.allSettled(targets.map(evaluate));
  const states = settled.filter(item => item.status === 'fulfilled').map(item => item.value);
  const failed = settled.map((item, index) => item.status === 'rejected' ? { target: targets[index].id, reason: String(item.reason?.message || 'provider failed').slice(0, 300) } : null).filter(Boolean);
  const ranked = agreementScores(states);
  if (mode === 'superposition' || ranked.length === 0) {
    return { mode, states: ranked, failed, totalLatencyMs: Date.now() - started, interpretation: 'Classical parallel evaluation; agreement is lexical Jaccard similarity, not quantum interference or calibrated probability.' };
  }
  const context = ranked.map(state => '[MODEL ' + state.target + ' | lexical_agreement=' + state.agreement + ']\\n' + state.text).join('\\n\\n---\\n\\n');
  const synthesis = await dispatch(synthProvider, synthModel, [
    { role: 'system', content: 'Synthesize independent model responses. Agreement is only a lexical similarity heuristic, not proof. Preserve disagreement, identify unsupported claims, and do not invent consensus.' },
    { role: 'user', content: 'Original prompt:\\n' + prompt + '\\n\\nIndependent model responses:\\n' + context }
  ], 1200);
  const output = typeof synthesis === 'string' ? synthesis : synthesis?.text;
  return { mode, collapsedOutput: String(output || ''), states: ranked, failed, totalLatencyMs: Date.now() - started, synthesis: { provider: synthProvider, model: synthModel }, interpretation: 'Classical parallel evaluation plus lexical-agreement ranking and model synthesis; not quantum computation.' };
}

module.exports = { DEFAULT_TARGETS, agreementScores, runMesh };
