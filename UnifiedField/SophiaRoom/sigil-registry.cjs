'use strict';
const fs = require('node:fs');
const path = require('node:path');

const REGISTRY_ID = 'HF-SIGIL-REGISTRY-W3-1';
const DEFAULT_REGISTRY = path.resolve(__dirname, '../../docs/identity/sigils/registry.json');

function createSigilResolver(options = {}) {
  const registryPath = path.resolve(options.registryPath || DEFAULT_REGISTRY);
  const assetRoot = path.resolve(options.assetRoot || path.join(path.dirname(registryPath), 'assets'));
  const manifest = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  if (manifest.registry_id !== REGISTRY_ID || manifest.schema_version !== '1.0.0') {
    throw new Error('Unsupported HeavenzFire sigil registry');
  }
  if (!Array.isArray(manifest.sigils)) throw new Error('Sigil registry has no sigils array');
  const records = new Map();
  for (const record of manifest.sigils) {
    if (!record || typeof record.id !== 'string' || !/^[a-z0-9-]+$/.test(record.id)) {
      throw new Error('Invalid canonical sigil ID');
    }
    if (records.has(record.id)) throw new Error('Duplicate canonical sigil ID: ' + record.id);
    const expected = path.resolve(assetRoot, record.id + '.svg');
    if (path.dirname(expected) !== assetRoot) throw new Error('Sigil asset path escapes asset root');
    if (record.asset !== 'assets/' + record.id + '.svg') throw new Error('Unexpected asset mapping for ' + record.id);
    records.set(record.id, Object.freeze({
      id: record.id,
      name: record.name,
      class: record.class,
      asset: record.asset,
      provenance: record.provenance
    }));
  }
  function get(id) {
    const record = records.get(id);
    if (!record) throw new RangeError('Unknown canonical sigil: ' + id);
    return record;
  }
  function readSvg(id) {
    const record = get(id);
    const file = path.join(assetRoot, id + '.svg');
    if (fs.lstatSync(file).isSymbolicLink()) throw new Error('Symlinked sigil assets are prohibited');
    const svg = fs.readFileSync(file, 'utf8');
    if (!svg.startsWith('<svg ') || !svg.includes('viewBox="0 0 100 100"') ||
        /<script|href=|<image|foreignObject/i.test(svg)) {
      throw new Error('Sigil SVG failed local safe-markup checks: ' + id);
    }
    return svg;
  }
  return Object.freeze({
    registryId: REGISTRY_ID,
    list: () => Array.from(records.values()),
    get,
    readSvg
  });
}

module.exports = { createSigilResolver, REGISTRY_ID };
