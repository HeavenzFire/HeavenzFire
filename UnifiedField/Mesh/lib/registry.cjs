'use strict';

const fs = require('node:fs');
const path = require('node:path');

class NodeRegistry {
  constructor(filePath) {
    this.filePath = filePath || null;
    this.nodes = new Map();
    if (this.filePath && fs.existsSync(this.filePath)) {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (!parsed || parsed.schema !== 'heavenzfire.mesh-registry.v1' || !Array.isArray(parsed.nodes)) {
        throw new Error('Invalid mesh registry schema');
      }
      for (const node of parsed.nodes) this.nodes.set(node.nodeId, node);
    }
  }

  persist() {
    if (!this.filePath) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const target = this.filePath + '.tmp';
    fs.writeFileSync(target, JSON.stringify({ schema: 'heavenzfire.mesh-registry.v1', nodes: [...this.nodes.values()] }, null, 2), { mode: 0o600 });
    fs.renameSync(target, this.filePath);
  }

  enroll(nodeId, publicKey, metadata = {}) {
    if (typeof nodeId !== 'string' || !/^[a-zA-Z0-9._-]{1,96}$/.test(nodeId)) throw new TypeError('Invalid nodeId');
    if (typeof publicKey !== 'string' || !publicKey.includes('BEGIN PUBLIC KEY')) throw new TypeError('A PEM public key is required');
    let parsedKey;
    try { parsedKey = require('node:crypto').createPublicKey(publicKey); } catch { throw new TypeError('A valid Ed25519 public key is required'); }
    if (parsedKey.asymmetricKeyType !== 'ed25519') throw new TypeError('A valid Ed25519 public key is required');
    const existing = this.nodes.get(nodeId);
    if (existing && existing.status === 'active') throw new Error('Node already enrolled');
    const record = { nodeId, publicKey, metadata: sanitizeMetadata(metadata), status: 'active', enrolledAt: new Date().toISOString(), lastSeenAt: null };
    this.nodes.set(nodeId, record);
    this.persist();
    return { ...record };
  }

  get(nodeId) {
    const node = this.nodes.get(nodeId);
    return node ? { ...node } : null;
  }

  list() {
    return [...this.nodes.values()].map(({ publicKey, ...node }) => ({ ...node }));
  }

  heartbeat(nodeId) {
    const node = this.nodes.get(nodeId);
    if (!node || node.status !== 'active') return false;
    node.lastSeenAt = new Date().toISOString();
    this.persist();
    return true;
  }

  revoke(nodeId) {
    const node = this.nodes.get(nodeId);
    if (!node) return false;
    node.status = 'revoked';
    node.revokedAt = new Date().toISOString();
    this.persist();
    return true;
  }
}

function sanitizeMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return {};
  const result = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (/^[a-zA-Z0-9_-]{1,40}$/.test(key) && ['string', 'number', 'boolean'].includes(typeof value)) {
      result[key] = String(value).slice(0, 160);
    }
  }
  return result;
}

module.exports = { NodeRegistry, sanitizeMetadata };
