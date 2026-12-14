'use strict';
function validKey(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(value)) return false;
  try { return Buffer.from(value, 'base64').length === 32; } catch { return false; }
}
function validCidr(value) {
  if (typeof value !== 'string') return false;
  const [address, prefix, extra] = value.split('/');
  if (extra !== undefined || !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(address) || !/^\d{1,2}$/.test(prefix)) return false;
  const octets = address.split('.').map(Number), bits = Number(prefix);
  return octets.every(n => n >= 0 && n <= 255) && bits >= 0 && bits <= 32;
}
function buildClientProfile({ privateKey, address, dns = [], peer, allowDefaultRoute = false }) {
  if (!validKey(privateKey)) throw new Error('valid locally-generated WireGuard private key required');
  if (!Array.isArray(address) || !address.length || address.some(x => !validCidr(x))) throw new Error('invalid interface address');
  if (!Array.isArray(dns) || dns.some(x => typeof x !== 'string' || !/^(?:\d{1,3}\.){3}\d{1,3}$/.test(x) || x.split('.').some(n => Number(n) > 255))) throw new Error('DNS must contain IPv4 addresses');
  if (!peer || !validKey(peer.publicKey)) throw new Error('valid peer public key required');
  if (typeof peer.endpoint !== 'string' || !/^(?:[a-zA-Z0-9.-]+|\[[0-9a-fA-F:]+\]):\d{1,5}$/.test(peer.endpoint)) throw new Error('invalid peer endpoint');
  const port = Number(peer.endpoint.split(':').at(-1));
  if (port < 1 || port > 65535) throw new Error('invalid peer endpoint port');
  if (!Array.isArray(peer.allowedIPs) || !peer.allowedIPs.length || peer.allowedIPs.some(x => !validCidr(x))) throw new Error('invalid peer AllowedIPs');
  if (!allowDefaultRoute && peer.allowedIPs.some(x => x === '0.0.0.0/0')) throw new Error('default route requires explicit allowDefaultRoute');
  if (peer.presharedKey && !validKey(peer.presharedKey)) throw new Error('invalid preshared key');
  const lines = ['[Interface]', 'PrivateKey = ' + privateKey, 'Address = ' + address.join(', ')];
  if (dns.length) lines.push('DNS = ' + dns.join(', '));
  lines.push('', '[Peer]', 'PublicKey = ' + peer.publicKey);
  if (peer.presharedKey) lines.push('PresharedKey = ' + peer.presharedKey);
  lines.push('AllowedIPs = ' + peer.allowedIPs.join(', '), 'Endpoint = ' + peer.endpoint, 'PersistentKeepalive = 25', '');
  return lines.join('\n');
}
function redactProfile(profile) { return String(profile).replace(/^(PrivateKey|PresharedKey)\s*=.*$/gim, '$1 = [REDACTED]'); }
module.exports = { validKey, validCidr, buildClientProfile, redactProfile };
