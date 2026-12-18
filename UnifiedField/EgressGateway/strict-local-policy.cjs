'use strict';

const net = require('node:net');

function isLoopbackHost(hostname) {
  if (typeof hostname !== 'string') return false;
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  const family = net.isIP(host);
  if (family === 4) return Number(host.split('.')[0]) === 127;
  if (family === 6) return host === '::1';
  return false;
}

function assertLoopbackUrl(value, label = 'endpoint') {
  let url;
  try { url = new URL(value); } catch { throw new Error(label + '_url_invalid'); }
  if (url.username || url.password || url.hash) throw new Error(label + '_credentials_or_fragment_denied');
  if (!['http:', 'https:'].includes(url.protocol) || !isLoopbackHost(url.hostname)) {
    const error = new Error(label + '_must_be_loopback_in_strict_local_only_mode');
    error.code = 'strict_local_only_remote_endpoint_denied';
    throw error;
  }
  return url;
}

function strictLocalOnly(env = process.env) {
  return env.HF_EGRESS_STRICT_LOCAL_ONLY === 'true';
}

module.exports = { isLoopbackHost, assertLoopbackUrl, strictLocalOnly };
