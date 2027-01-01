'use strict';

const dns = require('node:dns').promises;
const net = require('node:net');

function parseOrigin(value) {
  if (typeof value !== 'string' || value.length > 512) throw new Error('Origin must be a string no longer than 512 characters.');
  let url;
  try { url = new URL(value); } catch { throw new Error('Invalid origin URL.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Allowed origins must be exact HTTP(S) origins without credentials, paths, queries, or fragments.');
  }
  if (url.origin !== value) throw new Error('Allowed origins must use canonical lowercase origin form.');
  return url.origin;
}

function isPrivateAddress(address) {
  const family = net.isIP(address);
  if (family === 4) {
    const p = address.split('.').map(Number);
    return p[0] === 0 || p[0] === 10 || p[0] === 127 ||
      (p[0] === 100 && p[1] >= 64 && p[1] <= 127) ||
      (p[0] === 169 && p[1] === 254) ||
      (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
      (p[0] === 192 && p[1] === 168) ||
      (p[0] === 192 && p[1] === 0) ||
      (p[0] === 192 && p[1] === 88 && p[2] === 99) ||
      (p[0] === 192 && p[1] === 0 && p[2] === 2) ||
      (p[0] === 198 && (p[1] === 18 || p[1] === 19 || p[1] === 51 && p[2] === 100)) ||
      (p[0] === 203 && p[1] === 0 && p[2] === 113) ||
      p[0] >= 224;
  }
  if (family === 6) {
    const v = address.toLowerCase();
    if (v.startsWith('::ffff:')) {
      const mapped = v.slice(7);
      if (net.isIP(mapped) === 4) return isPrivateAddress(mapped);
      const words = mapped.split(':');
      if (words.length === 2 && words.every(word => /^[0-9a-f]{1,4}$/.test(word))) {
        const high = parseInt(words[0], 16), low = parseInt(words[1], 16);
        return isPrivateAddress([high >> 8, high & 255, low >> 8, low & 255].join('.'));
      }
      return true;
    }
    // Only global-unicast IPv6 (2000::/3) is eligible for online navigation.
    const first = parseInt(v.split(':')[0] || '0', 16);
    return !(first >= 0x2000 && first <= 0x3fff) || v.startsWith('2001:db8:');
  }
  return true;
}

function validateTarget(rawUrl, allowedOrigins, mode) {
  if (typeof rawUrl !== 'string' || rawUrl.length > 4096) throw Object.assign(new Error('URL is required and must be no longer than 4096 characters.'), { status: 400 });
  let url;
  try { url = new URL(rawUrl); } catch { throw Object.assign(new Error('Invalid URL.'), { status: 400 }); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw Object.assign(new Error('Only credential-free HTTP(S) URLs are allowed.'), { status: 400 });
  if (!allowedOrigins.has(url.origin)) throw Object.assign(new Error('Navigation blocked: origin is not in this session allowlist.'), { status: 403 });
  if (mode === 'online' && ['localhost', 'localhost.localdomain'].includes(url.hostname.toLowerCase())) throw Object.assign(new Error('Online sessions cannot access localhost.'), { status: 403 });
  return url;
}

function sameHostFamily(fromUrl, toUrl) {
  const from = fromUrl instanceof URL ? fromUrl : new URL(String(fromUrl));
  const to = toUrl instanceof URL ? toUrl : new URL(String(toUrl));
  // Conservative host-family rule: redirects must retain the exact hostname.
  // This avoids guessing registrable domains without a Public Suffix List.
  return from.hostname.toLowerCase() === to.hostname.toLowerCase();
}

function isHttpsRedirectDowngrade(fromUrl, toUrl) {
  const from = fromUrl instanceof URL ? fromUrl : new URL(String(fromUrl));
  const to = toUrl instanceof URL ? toUrl : new URL(String(toUrl));
  return from.protocol === 'https:' && to.protocol === 'http:';
}

async function assertPublicDns(hostname) {
  if (net.isIP(hostname)) {
    if (isPrivateAddress(hostname)) throw Object.assign(new Error('Online browser blocked a private or reserved network address.'), { status: 403 });
    return;
  }
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  if (!records.length || records.some(record => isPrivateAddress(record.address))) {
    throw Object.assign(new Error('Online browser blocked a hostname resolving to a private or reserved network address.'), { status: 403 });
  }
}

module.exports = { parseOrigin, isPrivateAddress, validateTarget, assertPublicDns, sameHostFamily, isHttpsRedirectDowngrade };
