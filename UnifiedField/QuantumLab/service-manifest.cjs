'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MANIFEST_PATH = path.join(__dirname, 'service-manifest.json');

function validateServiceList(items, label) {
  if (!Array.isArray(items)) throw new TypeError(label + ' must be an array');
  const ids = new Set();
  const ports = new Set();
  for (const item of items) {
    if (!item || typeof item !== 'object') throw new TypeError(label + ' entries must be objects');
    if (typeof item.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,63}$/.test(item.id)) {
      throw new TypeError(label + ' contains an invalid service id');
    }
    if (ids.has(item.id)) throw new TypeError(label + ' contains duplicate id: ' + item.id);
    ids.add(item.id);
    if (typeof item.name !== 'string' || !item.name.trim()) throw new TypeError(label + ' ' + item.id + ' requires a name');
    let url;
    try { url = new URL(item.url); } catch { throw new TypeError(label + ' ' + item.id + ' has an invalid URL'); }
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password) {
      throw new TypeError(label + ' ' + item.id + ' must use unauthenticated loopback HTTP');
    }
    if (!url.port || Number(url.port) < 1 || Number(url.port) > 65535 || !url.pathname.startsWith('/')) {
      throw new TypeError(label + ' ' + item.id + ' must declare a valid port and path');
    }
    if (ports.has(url.port)) throw new TypeError(label + ' contains duplicate port: ' + url.port);
    ports.add(url.port);
    if (!['required', 'optional'].includes(item.requirement)) throw new TypeError(label + ' ' + item.id + ' requires explicit required/optional status');
    if (item.healthSemantics !== 'http_reachability_only') throw new TypeError(label + ' ' + item.id + ' must label reachability-only health semantics');
    if (!Array.isArray(item.dependsOn)) throw new TypeError(label + ' ' + item.id + ' requires a dependsOn array');
  }
  for (const item of items) {
    for (const dependency of item.dependsOn) {
      if (!ids.has(dependency)) throw new TypeError(label + ' ' + item.id + ' references unknown dependency: ' + dependency);
      if (dependency === item.id) throw new TypeError(label + ' ' + item.id + ' cannot depend on itself');
    }
  }
  return true;
}

function validateManifest(manifest) {
  if (!manifest || manifest.schemaVersion !== 1) throw new TypeError('unsupported service manifest schemaVersion');
  validateServiceList(manifest.overviewEndpoints, 'overviewEndpoints');
  validateServiceList(manifest.buildTargets, 'buildTargets');
  if (!Array.isArray(manifest.workflows)) throw new TypeError('workflows must be an array');
  const workflowIds = new Set();
  const overviewIds = new Set(manifest.overviewEndpoints.map(item => item.id));
  for (const workflow of manifest.workflows) {
    if (!workflow || typeof workflow.id !== 'string' || workflowIds.has(workflow.id)) {
      throw new TypeError('workflows must have unique ids');
    }
    workflowIds.add(workflow.id);
    if (workflow.kind === 'cli' && typeof workflow.entrypoint !== 'string') {
      throw new TypeError('CLI workflows require an entrypoint');
    }
    if (!Array.isArray(workflow.dependsOn) || workflow.dependsOn.some(id => !overviewIds.has(id))) {
      throw new TypeError('workflow ' + workflow.id + ' has an unknown or missing dependency list');
    }
  }
  return true;
}

function loadManifest(file = MANIFEST_PATH) {
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  validateManifest(manifest);
  return manifest;
}

const manifest = loadManifest();
const overviewEndpoints = Object.freeze(manifest.overviewEndpoints.map(item => Object.freeze({ ...item })));
const buildTargets = Object.freeze(manifest.buildTargets.map(item => Object.freeze({ ...item })));

module.exports = { MANIFEST_PATH, manifest, overviewEndpoints, buildTargets, validateManifest, loadManifest };
