'use strict';

// The meta-router is the only public tool surface for future aggregated adapters.
const { TOOL_CATALOG } = require('./tool-catalog.cjs');
const { loadVerifiedAdapter } = require('./adapter-loader.cjs');
// It deliberately exposes two operations and never discovers arbitrary MCP servers.
const META_TOOLS = Object.freeze([
  {
    name: 'discover_tools',
    description: 'Discover tools that have explicit, versioned, approved manifests.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'invoke_tool',
    description: 'Invoke one manifest-authorized tool by its stable tool ID.',
    inputSchema: {
      type: 'object',
      properties: {
        toolId: { type: 'string' },
        arguments: { type: 'object' }
      },
      required: ['toolId'],
      additionalProperties: false
    }
  }
]);

function validateArguments(schema, args) {
  if (!schema || schema.type !== 'object' || !args || typeof args !== 'object' || Array.isArray(args)) {
    throw Object.assign(new Error('Tool arguments must match the manifest object schema.'), { code: 'invalid_arguments' });
  }
  for (const key of schema.required || []) {
    if (!Object.prototype.hasOwnProperty.call(args, key)) {
      throw Object.assign(new Error('Missing required argument: ' + key), { code: 'invalid_arguments' });
    }
  }
  if (schema.additionalProperties === false) {
    for (const key of Object.keys(args)) {
      if (!Object.prototype.hasOwnProperty.call(schema.properties || {}, key)) {
        throw Object.assign(new Error('Undeclared argument: ' + key), { code: 'invalid_arguments' });
      }
    }
  }
  for (const [key, value] of Object.entries(args)) {
    const rule = (schema.properties || {})[key];
    if (!rule) continue;
    if (rule.type === 'string' && typeof value !== 'string') throw Object.assign(new Error(key + ' must be a string.'), { code: 'invalid_arguments' });
    if (rule.type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) throw Object.assign(new Error(key + ' must be a finite number.'), { code: 'invalid_arguments' });
    if (rule.type === 'object' && (!value || typeof value !== 'object' || Array.isArray(value))) throw Object.assign(new Error(key + ' must be an object.'), { code: 'invalid_arguments' });
    if (rule.type === 'array' && (!Array.isArray(value) ||
        (rule.minItems !== undefined && value.length < rule.minItems) ||
        (rule.maxItems !== undefined && value.length > rule.maxItems) ||
        (rule.items?.type === 'string' && value.some(item => typeof item !== 'string')))) {
      throw Object.assign(new Error(key + ' must match the manifest array schema.'), { code: 'invalid_arguments' });
    }
  }
}

function createMetaRouter({ manifests = TOOL_CATALOG, adapters = new Map(), now = () => Date.now() } = {}) {
  const registry = new Map();
  for (const manifest of manifests) {
    if (!manifest || typeof manifest.toolId !== 'string' || !manifest.toolId || registry.has(manifest.toolId)) {
      throw new Error('tool_manifest_invalid_or_duplicate');
    }
    registry.set(manifest.toolId, Object.freeze({ ...manifest }));
  }

  function discoverTools() {
    return [...registry.values()].map(manifest => ({
      toolId: manifest.toolId,
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      inputSchema: manifest.inputSchema,
      risk: manifest.risk,
      scope: manifest.scope,
      enabled: manifest.enabled === true,
      approved: manifest.approved === true,
      adapterDigest: manifest.adapterDigest
    }));
  }

  async function invokeTool(input = {}) {
    const manifest = registry.get(input.toolId);
    if (!manifest) throw new Error('invoke_denied_no_manifest');
    if (manifest.enabled !== true || manifest.approved !== true) throw new Error('invoke_denied_not_approved');
    if (!Number.isFinite(manifest.approvalExpiresAt) || manifest.approvalExpiresAt <= now()) throw new Error('invoke_denied_approval_expired');
    if (manifest.costPolicy !== 'free_or_owned') throw new Error('invoke_denied_cost_policy');
    if (!manifest.inputSchema || !manifest.adapterId || !/^[a-f0-9]{64}$/i.test(manifest.adapterDigest || '')) {
      throw new Error('invoke_denied_incomplete_manifest');
    }
    if (!manifest.egress || manifest.egress.mode !== 'deny') throw new Error('invoke_denied_egress_policy');
    const adapter = adapters instanceof Map ? adapters.get(manifest.adapterId) : adapters[manifest.adapterId];
    if (!adapter || typeof adapter.invoke !== 'function') throw new Error('invoke_denied_adapter_unavailable');
    if (adapter.digest !== manifest.adapterDigest || adapter.pinned !== true) throw new Error('invoke_denied_adapter_digest_mismatch');
    if (adapter.sandboxed !== true || adapter.egressMode !== 'deny') throw new Error('invoke_denied_adapter_isolation');
    const args = input.arguments === undefined ? {} : input.arguments;
    validateArguments(manifest.inputSchema, args);
    return adapter.invoke(args, Object.freeze({
      toolId: manifest.toolId,
      manifestVersion: manifest.version,
      adapterDigest: manifest.adapterDigest,
      egressMode: 'deny'
    }));
  }

  async function call(name, args = {}) {
    if (name === 'discover_tools') return { content: [{ type: 'text', text: JSON.stringify({ tools: discoverTools() }) }] };
    if (name === 'invoke_tool') {
      const result = await invokeTool(args);
      return { content: [{ type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result ?? {}) }], structuredContent: result };
    }
    throw new Error('meta_router_exposes_only_discover_tools_and_invoke_tool');
  }

  async function close() {
    const values = adapters instanceof Map ? [...new Set(adapters.values())] : Object.values(adapters || {});
    await Promise.allSettled(values.filter(adapter => adapter && typeof adapter.close === 'function').map(adapter => adapter.close()));
  }

  return Object.freeze({ tools: META_TOOLS, discoverTools, invokeTool, call, close });
}


async function createVerifiedMetaRouter({
  manifests = TOOL_CATALOG,
  adapterRoot,
  approvalPublicKey,
  sandboxPublicKey,
  sandboxHost,
  now = () => Date.now()
} = {}) {
  const adapters = new Map();
  try {
    for (const manifest of manifests) {
      if (manifest.enabled !== true || manifest.approved !== true) continue;
      const adapter = await loadVerifiedAdapter({
        manifest, adapterRoot, approvalPublicKey, sandboxPublicKey, sandboxHost, now
      });
      if (adapters.has(manifest.adapterId)) {
        await adapter.close();
        throw new Error('adapter_registry_duplicate_id');
      }
      adapters.set(manifest.adapterId, adapter);
    }
    return createMetaRouter({ manifests, adapters, now });
  } catch (error) {
    await Promise.allSettled([...adapters.values()].map(adapter => adapter.close()));
    throw error;
  }
}

module.exports = { META_TOOLS, createMetaRouter, validateArguments, createVerifiedMetaRouter };
