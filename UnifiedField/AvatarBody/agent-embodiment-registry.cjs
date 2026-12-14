'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SCHEMA = 'heavenzfire.agent-embodiment-registry.v1';
const MAX_FILE_BYTES = 1024 * 1024;
const ID_RE = /^[a-z][a-z0-9-]{1,47}$/;
const PROVIDERS = new Set(['synthetic', 'heygen', 'local', 'browser', 'none']);
const DEFAULT_EMBODIMENT = Object.freeze({
  avatar: Object.freeze({ provider: 'synthetic', avatarId: null, assetRef: null }),
  voice: Object.freeze({ provider: 'local', voiceId: null, assetRef: null }),
  body: Object.freeze({ provider: 'avatar-body', bodyId: null })
});

function bounded(value, field, max = 120) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw new TypeError(field + '_invalid');
  }
  return value.trim();
}
function clone(value) { return JSON.parse(JSON.stringify(value)); }
function validateProfile(profile) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) throw new TypeError('profile_invalid');
  const allowed = ['avatar', 'voice', 'body'];
  if (Object.keys(profile).some(key => !allowed.includes(key))) throw new Error('profile_unknown_field');
  const out = {};
  for (const key of allowed) {
    const value = profile[key] === undefined ? DEFAULT_EMBODIMENT[key] : profile[key];
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(key + '_invalid');
    const allowedFields = key === 'body' ? ['provider', 'bodyId'] : ['provider', key === 'avatar' ? 'avatarId' : 'voiceId', 'assetRef'];
    if (Object.keys(value).some(field => !allowedFields.includes(field))) throw new Error(key + '_unknown_field');
    const provider = bounded(value.provider, key + '.provider', 32);
    if (!PROVIDERS.has(provider) && !(key === 'body' && provider === 'avatar-body')) throw new Error(key + '_provider_unsupported');
    const idField = key === 'avatar' ? 'avatarId' : key === 'voice' ? 'voiceId' : 'bodyId';
    const id = value[idField] == null ? null : bounded(value[idField], key + '.' + idField, 160);
    const item = { provider, [idField]: id };
    if (key !== 'body') item.assetRef = value.assetRef == null ? null : bounded(value.assetRef, key + '.assetRef', 240);
    out[key] = item;
  }
  return out;
}
function validateRecord(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw new TypeError('record_invalid');
  if (!ID_RE.test(record.agentId || '')) throw new Error('agent_id_invalid');
  const name = bounded(record.displayName, 'displayName', 80);
  const role = bounded(record.role, 'role', 80);
  const createdAt = bounded(record.createdAt, 'createdAt', 40);
  const updatedAt = bounded(record.updatedAt, 'updatedAt', 40);
  if (Number.isNaN(Date.parse(createdAt)) || Number.isNaN(Date.parse(updatedAt))) throw new Error('timestamp_invalid');
  return Object.freeze({
    agentId: record.agentId, displayName: name, role,
    embodiment: validateProfile(record.embodiment),
    createdAt: new Date(createdAt).toISOString(),
    updatedAt: new Date(updatedAt).toISOString()
  });
}
function validateDocument(document) {
  if (!document || document.schema !== SCHEMA || !Array.isArray(document.agents)) throw new Error('registry_schema_invalid');
  const seen = new Set();
  const agents = document.agents.map(record => {
    const valid = validateRecord(record);
    if (seen.has(valid.agentId)) throw new Error('duplicate_agent_id');
    seen.add(valid.agentId);
    return valid;
  });
  return { schema: SCHEMA, version: 1, agents };
}
function createAgentEmbodimentRegistry(options = {}) {
  const filePath = path.resolve(bounded(options.filePath, 'filePath', 1024));
  const now = typeof options.now === 'function' ? options.now : () => new Date().toISOString();
  const initialAgents = Array.isArray(options.initialAgents) ? options.initialAgents : [];
  let document;

  function persist(next) {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    try {
      const st = fs.lstatSync(filePath);
      if (st.isSymbolicLink() || !st.isFile()) throw new Error('registry_path_not_regular_file');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const raw = JSON.stringify(next, null, 2) + '\n';
    if (Buffer.byteLength(raw, 'utf8') > MAX_FILE_BYTES) throw new Error('registry_size_limit_exceeded');
    const temp = filePath + '.tmp-' + crypto.randomBytes(8).toString('hex');
    let fd;
    try {
      fd = fs.openSync(temp, 'wx', 0o600);
      fs.writeFileSync(fd, raw, 'utf8');
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      fd = undefined;
      fs.renameSync(temp, filePath);
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
      try { fs.unlinkSync(temp); } catch {}
    }
  }
  function readExisting() {
    let st;
    try { st = fs.lstatSync(filePath); } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
    if (st.isSymbolicLink() || !st.isFile()) throw new Error('registry_path_not_regular_file');
    if (st.size > MAX_FILE_BYTES) throw new Error('registry_size_limit_exceeded');
    return validateDocument(JSON.parse(fs.readFileSync(filePath, 'utf8')));
  }
  const existing = readExisting();
  if (existing) document = existing;
  else {
    const at = new Date(now()).toISOString();
    const agents = initialAgents.map(agent => validateRecord({
      agentId: agent.agentId || agent.id,
      displayName: agent.displayName || agent.name || agent.title || agent.id,
      role: agent.role || agent.title || agent.id,
      embodiment: agent.embodiment || DEFAULT_EMBODIMENT,
      createdAt: at, updatedAt: at
    }));
    document = validateDocument({ schema: SCHEMA, agents });
    persist(document);
  }
  function list() { return document.agents.map(clone); }
  function get(agentId) {
    const id = bounded(agentId, 'agentId', 48);
    const record = document.agents.find(item => item.agentId === id);
    return record ? clone(record) : null;
  }
  function upsert(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('agent_input_invalid');
    if (Object.keys(input).some(key => !['agentId', 'displayName', 'role', 'embodiment'].includes(key))) throw new Error('agent_input_unknown_field');
    const id = bounded(input.agentId, 'agentId', 48);
    if (!ID_RE.test(id)) throw new Error('agent_id_invalid');
    const previous = document.agents.find(item => item.agentId === id);
    const at = new Date(now()).toISOString();
    const nextRecord = validateRecord({
      agentId: id,
      displayName: input.displayName === undefined && previous ? previous.displayName : input.displayName,
      role: input.role === undefined && previous ? previous.role : input.role,
      embodiment: input.embodiment === undefined && previous ? previous.embodiment : input.embodiment,
      createdAt: previous ? previous.createdAt : at,
      updatedAt: at
    });
    const agents = document.agents.filter(item => item.agentId !== id);
    agents.push(nextRecord);
    agents.sort((a, b) => a.agentId.localeCompare(b.agentId));
    const next = validateDocument({ schema: SCHEMA, agents });
    persist(next);
    document = next;
    return get(id);
  }
  return Object.freeze({ list, get, upsert });
}
module.exports = { SCHEMA, DEFAULT_EMBODIMENT, createAgentEmbodimentRegistry, validateProfile, validateDocument };
