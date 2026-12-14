'use strict';
const https = require('node:https');
const tls = require('node:tls');
const MAX_DNS_MESSAGE = 65535;
function validateDnsMessage(message) {
  const data = Buffer.from(message);
  if (data.length < 12 || data.length > MAX_DNS_MESSAGE) throw new Error('invalid DNS message length');
  return data;
}
function createDotFrame(message) {
  const data = validateDnsMessage(message);
  const frame = Buffer.allocUnsafe(data.length + 2);
  frame.writeUInt16BE(data.length, 0); data.copy(frame, 2); return frame;
}
function parseDotFrame(frame) {
  const data = Buffer.from(frame);
  if (data.length < 2) throw new Error('incomplete DoT frame header');
  const size = data.readUInt16BE(0);
  if (size < 12 || data.length !== size + 2) throw new Error('invalid DoT frame size');
  return data.subarray(2);
}
function validateUpstream(url, mode) {
  const parsed = new URL(url);
  if (mode === 'doh' && parsed.protocol !== 'https:') throw new Error('DoH upstream must use HTTPS');
  if (mode === 'dot' && parsed.protocol !== 'tls:') throw new Error('DoT upstream must use tls://host:port');
  if (parsed.username || parsed.password || parsed.hash) throw new Error('upstream URL must not contain credentials or fragments');
  return parsed;
}
function forwardDoh({ upstream, message, timeoutMs = 5000 }) {
  const endpoint = validateUpstream(upstream, 'doh'), body = validateDnsMessage(message);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30000) throw new Error('timeoutMs must be 100..30000');
  return new Promise((resolve, reject) => {
    const req = https.request(endpoint, { method: 'POST', headers: { accept: 'application/dns-message', 'content-type': 'application/dns-message', 'content-length': body.length }, timeout: timeoutMs, rejectUnauthorized: true }, res => {
      const chunks = []; let total = 0;
      res.on('data', chunk => { total += chunk.length; if (total > MAX_DNS_MESSAGE) { req.destroy(new Error('DoH response too large')); return; } chunks.push(chunk); });
      res.on('end', () => {
        if (res.statusCode !== 200 || !String(res.headers['content-type'] || '').toLowerCase().startsWith('application/dns-message')) return reject(new Error('DoH upstream returned unexpected status or content type'));
        try { resolve(validateDnsMessage(Buffer.concat(chunks))); } catch (error) { reject(error); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('DoH upstream timeout'))); req.on('error', reject); req.end(body);
  });
}
function forwardDot({ upstream, message, timeoutMs = 5000 }) {
  const endpoint = validateUpstream(upstream, 'dot'), port = Number(endpoint.port || 853), frame = createDotFrame(message);
  if (!endpoint.hostname || !Number.isInteger(port) || port < 1 || port > 65535 || !Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 30000) throw new Error('invalid DoT endpoint or timeout');
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: endpoint.hostname, port, servername: endpoint.hostname, rejectUnauthorized: true });
    const chunks = []; let total = 0, expected = null, settled = false;
    const finish = error => { if (settled) return; settled = true; clearTimeout(timer); if (error) reject(error); };
    const timer = setTimeout(() => socket.destroy(new Error('DoT upstream timeout')), timeoutMs);
    socket.on('secureConnect', () => socket.write(frame));
    socket.on('data', chunk => {
      chunks.push(chunk); total += chunk.length;
      if (total > MAX_DNS_MESSAGE + 2) return socket.destroy(new Error('DoT response too large'));
      const joined = Buffer.concat(chunks, total);
      if (expected === null && total >= 2) expected = joined.readUInt16BE(0) + 2;
      if (expected !== null && total >= expected) { try { resolve(parseDotFrame(joined.subarray(0, expected))); finish(); socket.end(); } catch (error) { socket.destroy(); finish(error); } }
    });
    socket.on('error', finish);
    socket.on('end', () => { if (expected === null || total < expected) finish(new Error('truncated DoT response')); });
  });
}
module.exports = { MAX_DNS_MESSAGE, validateDnsMessage, createDotFrame, parseDotFrame, validateUpstream, forwardDoh, forwardDot };
