'use strict';

const tls = require('node:tls');
const DEFAULT_HYBRID_GROUP = 'X25519MLKEM768';

function supportedGroups(tlsModule = tls) {
  if (typeof tlsModule.getGroups !== 'function') return [];
  try { return tlsModule.getGroups(); } catch { return []; }
}

function supportsGroup(group, tlsModule = tls) {
  const groups = supportedGroups(tlsModule);
  if (groups.length) return groups.includes(group);
  if (typeof tlsModule.createSecureContext !== 'function') return false;
  try {
    tlsModule.createSecureContext({
      ecdhCurve: group,
      minVersion: 'TLSv1.3',
      maxVersion: 'TLSv1.3'
    });
    return true;
  } catch {
    return false;
  }
}

function configureServerTls(material, options = {}) {
  const profile = options.profile || process.env.HF_PEERLINK_TLS_PROFILE || 'hybrid-required';
  if (profile !== 'hybrid-required' && profile !== 'classical-compat') {
    throw new Error('unsupported PeerLink TLS profile');
  }
  const group = options.group || process.env.HF_PEERLINK_TLS_GROUP || DEFAULT_HYBRID_GROUP;
  const tlsModule = options.tlsModule || tls;
  const required = profile === 'hybrid-required' ? group : 'X25519';
  if (!supportsGroup(required, tlsModule)) {
    const error = new Error('PeerLink TLS runtime does not support required group ' + required);
    error.code = profile === 'hybrid-required' ? 'pqc_tls_group_unavailable' : 'classical_tls_group_unavailable';
    throw error;
  }
  return {
    key: material.key,
    cert: material.cert,
    minVersion: 'TLSv1.3',
    maxVersion: 'TLSv1.3',
    ecdhCurve: required
  };
}

function configureClientTls(url, options = {}) {
  if (url.protocol !== 'https:') {
    return { profile: 'loopback-development', encrypted: false };
  }
  const profile = options.profile || process.env.HF_PEERLINK_TLS_PROFILE || 'hybrid-required';
  if (profile !== 'hybrid-required' && profile !== 'classical-compat') {
    throw new Error('unsupported PeerLink TLS profile');
  }
  const group = options.group || process.env.HF_PEERLINK_TLS_GROUP || DEFAULT_HYBRID_GROUP;
  const tlsModule = options.tlsModule || tls;
  const required = profile === 'hybrid-required' ? group : 'X25519';
  if (!supportsGroup(required, tlsModule)) {
    const error = new Error('PeerLink TLS runtime does not support required group ' + required);
    error.code = 'pqc_tls_group_unavailable';
    throw error;
  }
  // Node's built-in fetch/Undici uses process TLS defaults. Restrict the
  // offered group to the configured profile to prevent classical fallback.
  tlsModule.DEFAULT_ECDH_CURVE = required;
  tlsModule.DEFAULT_MIN_VERSION = 'TLSv1.3';
  return { profile, encrypted: true, group: required, minVersion: 'TLSv1.3' };
}

module.exports = { DEFAULT_HYBRID_GROUP, configureServerTls, configureClientTls, supportsGroup };
